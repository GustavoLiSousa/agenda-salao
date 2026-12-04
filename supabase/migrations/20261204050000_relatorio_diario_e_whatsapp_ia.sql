-- Relatório diário de falhas por e-mail ao administrador.
-- O servidor do app (com o segredo) lê as falhas abertas, os problemas e as
-- sugestões em aberto, sem e-mail nem telefone de quem abriu.
create or replace function public.server_fix_report(p_secret text)
returns jsonb language plpgsql security definer set search_path = public, private as $$
declare v jsonb;
begin
  perform private.check_push_secret(p_secret);
  select jsonb_build_object(
    'errors', coalesce((select jsonb_agg(to_jsonb(e) - 'user_id' order by e.occurrences desc)
                          from (select * from public.app_errors where resolved_at is null
                                order by occurrences desc limit 60) e), '[]'::jsonb),
    'tickets', coalesce((select jsonb_agg(to_jsonb(t) - 'author_email' - 'user_id' order by t.created_at)
                           from (select * from public.support_tickets
                                  where (kind = 'problema' and status in ('aberto', 'em_andamento'))
                                     or (kind = 'ideia' and status in ('aberto', 'em_avaliacao', 'planejada'))
                                  order by created_at limit 80) t), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at)
                            from public.support_messages m
                           where m.author <> 'sistema' and m.ticket_id in (
                             select id from public.support_tickets
                              where (kind = 'problema' and status in ('aberto', 'em_andamento'))
                                 or (kind = 'ideia' and status in ('aberto', 'em_avaliacao', 'planejada')))), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke execute on function public.server_fix_report(text) from public;
grant execute on function public.server_fix_report(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Atendente no WhatsApp: a cliente manda mensagem para o número do salão
-- (API oficial da Meta) e recebe uma única resposta com um link pessoal.
-- O link vale uma vez, por 30 minutos, só para aquele número, e já abre o
-- assistente do salão com a conta dela.
-- ---------------------------------------------------------------------
create table if not exists private.salon_whatsapp_agent (
  salon_id     uuid primary key references public.salons(id) on delete cascade,
  enabled      boolean not null default false,
  verify_token text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  app_secret   text,
  updated_at   timestamptz not null default now()
);

create table if not exists private.wa_link_tokens (
  token_hash text primary key,
  salon_id   uuid not null references public.salons(id) on delete cascade,
  phone      text not null,
  name       text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes',
  used_at    timestamptz
);
create index if not exists wa_link_tokens_recent on private.wa_link_tokens (salon_id, phone, created_at desc);

-- Tela do dono: liga/desliga e guarda a chave secreta do app da Meta
create or replace function public.save_whatsapp_agent(p_salon uuid, p_enabled boolean, p_app_secret text default null)
returns void language plpgsql security definer set search_path = public, private, extensions as $$
declare v_secret text := nullif(trim(coalesce(p_app_secret, '')), '');
begin
  if not public.is_salon_owner(p_salon) then raise exception 'Só o dono pode configurar o atendente.'; end if;
  if v_secret is not null and v_secret !~ '^[a-f0-9]{32}$' then
    raise exception 'A chave secreta do app tem 32 letras e números (Configurações do app › Básico › Chave secreta do aplicativo).';
  end if;
  insert into private.salon_whatsapp_agent (salon_id, enabled, app_secret)
  values (p_salon, false, v_secret)
  on conflict (salon_id) do update
    set app_secret = coalesce(v_secret, salon_whatsapp_agent.app_secret), updated_at = now();
  if p_enabled then
    if not exists (select 1 from private.salon_whatsapp where salon_id = p_salon and provider = 'meta') then
      raise exception 'Conecte antes o número pela API oficial do WhatsApp (Meta), logo acima.';
    end if;
    if (select app_secret from private.salon_whatsapp_agent where salon_id = p_salon) is null then
      raise exception 'Cole a chave secreta do app da Meta para ligar o atendente.';
    end if;
  end if;
  update private.salon_whatsapp_agent set enabled = p_enabled, updated_at = now() where salon_id = p_salon;
end $$;

-- Mostra o estado para o dono (nunca devolve a chave secreta)
create or replace function public.whatsapp_agent_status(p_salon uuid)
returns table (enabled boolean, verify_token text, has_app_secret boolean, meta_connected boolean)
language plpgsql security definer set search_path = public, private, extensions as $$
begin
  if not public.is_salon_owner(p_salon) then return; end if;
  insert into private.salon_whatsapp_agent (salon_id) values (p_salon) on conflict do nothing;
  return query
    select a.enabled, a.verify_token, a.app_secret is not null,
           exists (select 1 from private.salon_whatsapp w where w.salon_id = p_salon and w.provider = 'meta')
      from private.salon_whatsapp_agent a where a.salon_id = p_salon;
end $$;

-- Servidor do app: dados do salão para o endereço do webhook
create or replace function public.server_wa_config(p_secret text, p_slug text)
returns table (salon_id uuid, slug text, name text, enabled boolean, verify_token text, app_secret text,
               phone_number_id text, access_token text, has_feature boolean)
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_push_secret(p_secret);
  return query
    select s.id, s.slug, s.name, a.enabled, a.verify_token, a.app_secret,
           w.config->>'phone_number_id', w.config->>'access_token',
           coalesce(public.salon_has_feature(s.id, 'agente_whatsapp'), true)
      from public.salons s
      join private.salon_whatsapp_agent a on a.salon_id = s.id
      left join private.salon_whatsapp w on w.salon_id = s.id and w.provider = 'meta'
     where s.slug = p_slug;
end $$;

-- Cria o link pessoal. Responde no máximo uma vez a cada 6 horas para o mesmo
-- número (a cliente que manda várias mensagens recebe um link só).
create or replace function public.server_wa_issue_link(p_secret text, p_salon uuid, p_phone text, p_name text default null)
returns text language plpgsql security definer set search_path = public, private, extensions as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_token text;
begin
  perform private.check_push_secret(p_secret);
  if length(v_phone) < 10 or length(v_phone) > 15 then return null; end if;
  if exists (select 1 from private.wa_link_tokens
              where salon_id = p_salon and phone = v_phone and created_at > now() - interval '6 hours') then
    return null;
  end if;
  -- trava contra enxurrada: 300 links por hora por salão
  if (select count(*) from private.wa_link_tokens where salon_id = p_salon and created_at > now() - interval '1 hour') >= 300 then
    return null;
  end if;
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into private.wa_link_tokens (token_hash, salon_id, phone, name)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), p_salon, v_phone, left(nullif(trim(p_name), ''), 80));
  delete from private.wa_link_tokens where created_at < now() - interval '7 days';
  return v_token;
end $$;

-- Usa o link: vale uma vez e por 30 minutos. Devolve o salão e o número.
create or replace function public.server_wa_consume(p_secret text, p_token text)
returns table (slug text, phone text, name text)
language plpgsql security definer set search_path = public, private, extensions as $$
declare v private.wa_link_tokens;
begin
  perform private.check_push_secret(p_secret);
  update private.wa_link_tokens t set used_at = now()
   where t.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
     and t.used_at is null and t.expires_at > now()
  returning t.* into v;
  if v.token_hash is null then return; end if;
  return query select s.slug, v.phone, v.name from public.salons s where s.id = v.salon_id;
end $$;

-- Conta de cliente ligada a este WhatsApp (a mais usada recentemente).
-- Contas da equipe e do administrador nunca entram por link de WhatsApp.
create or replace function public.server_wa_account(p_secret text, p_phone text)
returns table (user_id uuid, email text, staff boolean)
language plpgsql security definer set search_path = public, private, auth as $$
declare v_local text := regexp_replace(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '^55(?=\d{10,11}$)', '');
begin
  perform private.check_push_secret(p_secret);
  return query
    select u.id, u.email::text,
           exists (select 1 from public.salon_members m where m.user_id = u.id)
             or exists (select 1 from public.platform_admins a where a.user_id = u.id)
      from auth.users u
     where regexp_replace(regexp_replace(coalesce(u.raw_user_meta_data->>'phone', ''), '\D', '', 'g'), '^55(?=\d{10,11}$)', '') = v_local
     order by u.last_sign_in_at desc nulls last
     limit 1;
end $$;

revoke execute on function public.save_whatsapp_agent(uuid, boolean, text) from public, anon;
revoke execute on function public.whatsapp_agent_status(uuid) from public, anon;
grant execute on function public.save_whatsapp_agent(uuid, boolean, text) to authenticated;
grant execute on function public.whatsapp_agent_status(uuid) to authenticated;
revoke execute on function public.server_wa_config(text, text) from public;
revoke execute on function public.server_wa_issue_link(text, uuid, text, text) from public;
revoke execute on function public.server_wa_consume(text, text) from public;
revoke execute on function public.server_wa_account(text, text) from public;
grant execute on function public.server_wa_config(text, text) to anon, authenticated;
grant execute on function public.server_wa_issue_link(text, uuid, text, text) to anon, authenticated;
grant execute on function public.server_wa_consume(text, text) to anon, authenticated;
grant execute on function public.server_wa_account(text, text) to anon, authenticated;
