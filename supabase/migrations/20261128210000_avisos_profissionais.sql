-- =====================================================================
-- Avisos para o profissional: novo agendamento, cliente desmarcou e
-- cliente remarcou.
--
-- Como funciona:
--  1. Um gatilho na tabela de agendamentos cria um aviso (tabela
--     notifications) para quem atende aquele horário. Vale para todo
--     caminho: link do salão, link pessoal do cliente e balcão.
--  2. O painel aberto recebe o aviso na hora (Supabase Realtime), toca
--     um som e mostra um balão.
--  3. O servidor do app manda uma notificação no celular (Web Push)
--     para os aparelhos em que o profissional ativou os avisos.
--
-- Só cria coisas novas. Se der qualquer erro ao criar o aviso, o
-- agendamento continua valendo (o aviso nunca bloqueia o cliente).
-- =====================================================================

create schema if not exists private;
create extension if not exists pgcrypto with schema extensions;

create table if not exists private.app_secrets (
  name  text primary key,
  value text not null
);

-- ---------------------------------------------------------------------
-- Avisos
-- ---------------------------------------------------------------------
create table if not exists public.notifications (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references auth.users(id) on delete cascade,
  salon_id       uuid references public.salons(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete cascade,
  kind           text not null check (kind in ('novo', 'desmarcado', 'remarcado', 'teste')),
  title          text not null,
  body           text not null,
  url            text not null default '/painel/agenda',
  created_at     timestamptz not null default now(),
  read_at        timestamptz,
  -- envio para o celular: pending = falta mandar, done = já tratado
  push_state     text not null default 'pending' check (push_state in ('pending', 'done'))
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_push_idx on public.notifications (created_at) where push_state = 'pending';

alter table public.notifications enable row level security;
drop policy if exists "ve os proprios avisos" on public.notifications;
create policy "ve os proprios avisos" on public.notifications for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Aparelhos que recebem notificação (um por navegador/celular)
-- ---------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  endpoint    text primary key check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  user_id     uuid not null references auth.users(id) on delete cascade,
  p256dh      text not null check (length(p256dh) <= 200),
  auth        text not null check (length(auth) <= 100),
  user_agent  text check (user_agent is null or length(user_agent) <= 300),
  created_at  timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "ve os proprios aparelhos" on public.push_subscriptions;
create policy "ve os proprios aparelhos" on public.push_subscriptions for select to authenticated
  using (user_id = auth.uid());

-- Salva (ou passa para a conta atual) o aparelho deste navegador
create or replace function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Entre na sua conta para ativar os avisos.'; end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, user_agent)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, created_at = now();
end $$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void
language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- Marca todos os avisos da pessoa como lidos
create or replace function public.mark_notifications_read()
returns void
language sql security definer set search_path = public as $$
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null;
$$;

-- Aviso de teste para a própria pessoa (botão "Enviar aviso de teste")
create or replace function public.send_test_notification()
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
  insert into public.notifications (user_id, kind, title, body, url)
  values (auth.uid(), 'teste', 'Avisos funcionando ✅',
          'É assim que você vai saber quando um cliente marcar ou desmarcar.', '/painel/avisos');
end $$;

-- ---------------------------------------------------------------------
-- Texto do aviso
-- ---------------------------------------------------------------------
create or replace function private.when_text(p_at timestamptz, p_tz text)
returns text language sql stable as $$
  select (array['dom','seg','ter','qua','qui','sex','sáb'])[extract(dow from p_at at time zone p_tz)::int + 1]
         || ' ' || to_char(p_at at time zone p_tz, 'DD/MM') || ' às ' || to_char(p_at at time zone p_tz, 'HH24:MI');
$$;

-- Quem recebe: o profissional do horário (se tiver login). Se ele não
-- tiver login, os donos do salão. Quem fez a ação não recebe o próprio aviso.
create or replace function private.notify_appointment(
  a public.appointments, p_kind text, p_old_start timestamptz default null
) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  v_tz      text;
  v_client  text;
  v_service text;
  v_pro     text;
  v_title   text;
  v_body    text;
  v_url     text;
  v_by_salon boolean := coalesce(a.cancel_reason, '') ilike '%salão%';
  r record;
begin
  select coalesce(s.timezone, 'America/Sao_Paulo') into v_tz from public.salons s where s.id = a.salon_id;
  select coalesce(nullif(trim(c.name), ''), c.phone) into v_client from public.clients c where c.id = a.client_id;
  select sv.name into v_service from public.services sv where sv.id = a.service_id;
  select p.name into v_pro from public.professionals p where p.id = a.professional_id;
  v_client := coalesce(v_client, 'Cliente');
  v_url := '/painel/agenda?data=' || to_char(a.starts_at at time zone v_tz, 'YYYY-MM-DD');

  for r in
    with pro_users as (
      select p.user_id from public.professionals p where p.id = a.professional_id and p.user_id is not null
      union
      select m.user_id from public.salon_members m where m.salon_id = a.salon_id and m.professional_id = a.professional_id
    ), targets as (
      select user_id, true as is_pro from pro_users
      union
      select m.user_id, false from public.salon_members m
       where m.salon_id = a.salon_id and m.role = 'owner' and not exists (select 1 from pro_users)
    )
    select distinct on (user_id) user_id, is_pro from targets
     where user_id is distinct from auth.uid()
     order by user_id, is_pro desc
  loop
    if p_kind = 'novo' then
      v_title := 'Novo agendamento: ' || v_client;
      v_body := coalesce(v_service, 'Serviço') || ' · ' || private.when_text(a.starts_at, v_tz);
    elsif p_kind = 'remarcado' then
      v_title := v_client || ' remarcou';
      v_body := coalesce(v_service, 'Serviço') || ' · de ' || private.when_text(p_old_start, v_tz)
                || ' para ' || private.when_text(a.starts_at, v_tz);
    else
      v_title := case when v_by_salon then 'Horário desmarcado pelo salão: ' || v_client
                      else v_client || ' desmarcou' end;
      v_body := coalesce(v_service, 'Serviço') || ' · ' || private.when_text(a.starts_at, v_tz) || ' · horário livre';
    end if;
    if not r.is_pro then v_body := v_body || ' · com ' || coalesce(v_pro, 'profissional'); end if;

    insert into public.notifications (user_id, salon_id, appointment_id, kind, title, body, url)
    values (r.user_id, a.salon_id, a.id, p_kind, left(v_title, 200), left(v_body, 300), v_url);
  end loop;
end $$;

create or replace function private.appointment_notify_trigger()
returns trigger
language plpgsql security definer set search_path = public, private as $$
declare
  v_old_start timestamptz;
begin
  begin
    if tg_op = 'INSERT' then
      -- reserva esperando o sinal ainda não é um horário garantido
      if new.status = 'confirmed' and new.payment_status is distinct from 'pending' then
        -- remarcação pelo cliente: o horário antigo foi desmarcado nesta mesma operação
        select x.starts_at into v_old_start from public.appointments x
         where x.client_id = new.client_id and x.professional_id = new.professional_id
           and x.id <> new.id and x.cancel_reason = 'Remarcado pelo cliente' and x.cancelled_at = now()
         order by x.starts_at limit 1;
        if v_old_start is not null then
          perform private.notify_appointment(new, 'remarcado', v_old_start);
        else
          perform private.notify_appointment(new, 'novo');
        end if;
      end if;
    elsif old.status = 'confirmed' and new.status = 'cancelled' then
      -- remarcação avisa uma vez só (no horário novo); reserva sem sinal nunca foi avisada
      if coalesce(new.cancel_reason, '') <> 'Remarcado pelo cliente' and old.payment_status is distinct from 'pending' then
        perform private.notify_appointment(new, 'desmarcado');
      end if;
    elsif old.payment_status = 'pending' and new.payment_status = 'paid' and new.status = 'confirmed' then
      perform private.notify_appointment(new, 'novo');
    end if;
  exception when others then
    -- o aviso nunca pode impedir o agendamento
    raise warning 'aviso do agendamento % falhou: %', new.id, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists appointments_notify on public.appointments;
create trigger appointments_notify
  after insert or update of status, payment_status on public.appointments
  for each row execute function private.appointment_notify_trigger();

-- ---------------------------------------------------------------------
-- Envio para o celular (chamado pelo servidor do app com o segredo)
-- ---------------------------------------------------------------------
create or replace function private.check_push_secret(p_secret text)
returns void language plpgsql security definer set search_path = private, extensions as $$
begin
  if p_secret is null or not exists (
    select 1 from private.app_secrets
     where name = 'push_sha256' and value = encode(extensions.digest(p_secret, 'sha256'), 'hex')
  ) then
    raise exception 'forbidden';
  end if;
end $$;

-- Pega os avisos ainda não enviados (de no máximo 1 hora atrás) e os
-- aparelhos de cada pessoa. Cada aviso sai uma vez só.
create or replace function public.server_push_outbox(p_secret text)
returns table (notification_id bigint, endpoint text, p256dh text, auth text, title text, body text, url text, kind text)
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_push_secret(p_secret);
  return query
    with taken as (
      update public.notifications n set push_state = 'done'
       where n.id in (
         select x.id from public.notifications x
          where x.push_state = 'pending'
          order by x.id
          limit 200
          for update skip locked
       )
      returning n.id, n.user_id, n.title, n.body, n.url, n.kind, n.created_at
    )
    select t.id, s.endpoint, s.p256dh, s.auth, t.title, t.body, t.url, t.kind
      from taken t
      join public.push_subscriptions s on s.user_id = t.user_id
     where t.created_at > now() - interval '1 hour';
end $$;

-- Aparelho que não existe mais (desinstalou, trocou de celular...)
create or replace function public.server_push_gone(p_secret text, p_endpoint text)
returns void language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_push_secret(p_secret);
  delete from public.push_subscriptions where endpoint = p_endpoint;
end $$;

-- Ninguém chama as funções internas pela API
revoke all on function private.notify_appointment(public.appointments, text, timestamptz) from public;
revoke all on function private.appointment_notify_trigger() from public;
revoke all on function private.check_push_secret(text) from public;
revoke all on function private.when_text(timestamptz, text) from public;
-- as funções server_* só funcionam com o segredo do servidor
grant execute on function public.server_push_outbox(text) to anon, authenticated;
grant execute on function public.server_push_gone(text, text) to anon, authenticated;
revoke execute on function public.save_push_subscription(text, text, text, text) from public, anon;
revoke execute on function public.remove_push_subscription(text) from public, anon;
revoke execute on function public.mark_notifications_read() from public, anon;
revoke execute on function public.send_test_notification() from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text) to authenticated;
grant execute on function public.mark_notifications_read() to authenticated;
grant execute on function public.send_test_notification() to authenticated;

-- ---------------------------------------------------------------------
-- Painel aberto recebe o aviso na hora
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
