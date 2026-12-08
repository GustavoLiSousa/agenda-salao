-- =====================================================================
-- Fase 10: WhatsApp do salão por QR code (Evolution API)
-- O dono liga o número lendo um QR code na tela Automações, sem conta no
-- Facebook. Vale para os lembretes e para a resposta automática com o link.
-- Pode rodar mais de uma vez.
-- =====================================================================

-- 1) Novo tipo de conexão: 'qrcode'
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'private.salon_whatsapp'::regclass and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%provider%'
  loop
    execute format('alter table private.salon_whatsapp drop constraint %I', c);
  end loop;
end $$;
alter table private.salon_whatsapp
  add constraint salon_whatsapp_provider_check check (provider in ('zapi', 'meta', 'qrcode'));

-- 2) Salvar a conexão (o servidor do app grava a instância e o segredo do webhook)
create or replace function public.save_salon_whatsapp(p_salon uuid, p_provider text, p_config jsonb)
returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if not public.is_salon_owner(p_salon) then raise exception 'Só o dono pode conectar o WhatsApp.'; end if;
  if p_provider = 'zapi' then
    if coalesce(p_config->>'instance', '') !~ '^[A-Za-z0-9]{6,80}$' or coalesce(p_config->>'token', '') !~ '^[A-Za-z0-9]{6,120}$' then
      raise exception 'Confira o ID da instância e o token da Z-API.';
    end if;
  elsif p_provider = 'meta' then
    if coalesce(p_config->>'phone_number_id', '') !~ '^[0-9]{6,30}$' or length(coalesce(p_config->>'access_token', '')) < 20 then
      raise exception 'Confira o ID do número e o token da Meta.';
    end if;
  elsif p_provider = 'qrcode' then
    if coalesce(p_config->>'instance', '') !~ '^ai[a-f0-9]{32}$' or coalesce(p_config->>'hook', '') !~ '^[a-f0-9]{32,64}$' then
      raise exception 'Conexão por QR code inválida. Tente gerar o QR code de novo.';
    end if;
  else
    raise exception 'Escolha o provedor do WhatsApp.';
  end if;
  insert into private.salon_whatsapp (salon_id, provider, config) values (p_salon, p_provider, p_config)
  on conflict (salon_id) do update
    set provider = excluded.provider, config = excluded.config,
        connected_at = case when salon_whatsapp.provider = excluded.provider
                             and salon_whatsapp.config->>'instance' = excluded.config->>'instance'
                            then salon_whatsapp.connected_at else now() end;
end $$;

-- 3) Estado para o dono (nunca devolve token nem segredo)
create or replace function public.salon_whatsapp_status(p_salon uuid)
returns table (provider text, connected_at timestamptz, label text)
language plpgsql stable security definer set search_path = public, private as $$
begin
  if not public.is_salon_owner(p_salon) then return; end if;
  return query
    select w.provider, w.connected_at,
           case w.provider
             when 'zapi' then 'Instância ' || left(w.config->>'instance', 6) || '…'
             when 'qrcode' then coalesce('Número ' || (w.config->>'number'), 'aguardando a leitura do QR code')
             else 'Número ' || (w.config->>'phone_number_id') end
      from private.salon_whatsapp w where w.salon_id = p_salon;
end $$;

-- 4) Servidor do app: dados do salão para a resposta automática por QR code
create or replace function public.server_wa_qr_config(p_secret text, p_salon uuid)
returns table (salon_id uuid, slug text, name text, enabled boolean, hook text, instance text, has_feature boolean)
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_push_secret(p_secret);
  return query
    select s.id, s.slug, s.name, coalesce(a.enabled, false), w.config->>'hook', w.config->>'instance',
           coalesce(public.salon_has_feature(s.id, 'agente_whatsapp'), true)
      from public.salons s
      join private.salon_whatsapp w on w.salon_id = s.id and w.provider = 'qrcode'
      left join private.salon_whatsapp_agent a on a.salon_id = s.id
     where s.id = p_salon;
end $$;
revoke execute on function public.server_wa_qr_config(text, uuid) from public;
grant execute on function public.server_wa_qr_config(text, uuid) to anon, authenticated;

-- 5) Resposta automática: com QR code não precisa de chave secreta da Meta
create or replace function public.save_whatsapp_agent(p_salon uuid, p_enabled boolean, p_app_secret text default null)
returns void language plpgsql security definer set search_path = public, private, extensions as $$
declare
  v_secret text := nullif(trim(coalesce(p_app_secret, '')), '');
  v_provider text;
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
    select provider into v_provider from private.salon_whatsapp where salon_id = p_salon;
    if v_provider is null or v_provider = 'zapi' then
      raise exception 'Conecte antes o WhatsApp do salão pelo QR code, logo acima.';
    end if;
    if v_provider = 'meta' and (select app_secret from private.salon_whatsapp_agent where salon_id = p_salon) is null then
      raise exception 'Cole a chave secreta do app da Meta para ligar o atendente.';
    end if;
  end if;
  update private.salon_whatsapp_agent set enabled = p_enabled, updated_at = now() where salon_id = p_salon;
end $$;

drop function if exists public.whatsapp_agent_status(uuid);
create function public.whatsapp_agent_status(p_salon uuid)
returns table (enabled boolean, verify_token text, has_app_secret boolean, meta_connected boolean, provider text)
language plpgsql security definer set search_path = public, private, extensions as $$
begin
  if not public.is_salon_owner(p_salon) then return; end if;
  insert into private.salon_whatsapp_agent (salon_id) values (p_salon) on conflict do nothing;
  return query
    select a.enabled, a.verify_token, a.app_secret is not null,
           exists (select 1 from private.salon_whatsapp w where w.salon_id = p_salon and w.provider = 'meta'),
           (select w.provider from private.salon_whatsapp w where w.salon_id = p_salon)
      from private.salon_whatsapp_agent a where a.salon_id = p_salon;
end $$;
revoke execute on function public.whatsapp_agent_status(uuid) from public, anon;
grant execute on function public.whatsapp_agent_status(uuid) to authenticated;
