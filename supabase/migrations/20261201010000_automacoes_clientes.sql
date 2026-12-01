-- =====================================================================
-- Automações para o cliente:
--   1. Lista de espera: dia cheio -> cliente pede para ser avisado; se
--      alguém desmarcar, todos da lista daquele dia recebem o aviso.
--   2. Lembretes anti-falta 24h e 2h antes, com "Confirmar" e "Reagendar".
--   3. Campanha de retorno: cliente sumido há 30/45 dias recebe convite
--      (com cupom, se o salão quiser).
--   4. Pesquisa pós-atendimento (nota de 1 a 5). Nota 5 -> convite para
--      avaliar no Google. Nota baixa -> alerta privado para o dono.
--   5. Agendamento abandonado: começou a marcar e não terminou -> mensagem
--      oferecendo ajuda.
--
-- Como sai a mensagem: cada automação grava uma linha em message_outbox
-- (WhatsApp) e, se o cliente tem conta, um aviso em notifications
-- (notificação no celular pelo app). O servidor do app envia.
--
-- PRECISA do arquivo avisos_profissionais.sql rodado antes.
-- Só cria coisas novas; nada é apagado.
-- =====================================================================

create schema if not exists private;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Ajustes do salão (tela Automações)
-- ---------------------------------------------------------------------
alter table public.salons
  add column if not exists auto_reminders     boolean not null default true,
  add column if not exists auto_waitlist      boolean not null default true,
  add column if not exists auto_return        boolean not null default false,
  add column if not exists return_days_first  int not null default 30,
  add column if not exists return_days_second int default 45,
  add column if not exists return_coupon      text,
  add column if not exists auto_nps           boolean not null default true,
  add column if not exists google_review_url  text,
  add column if not exists auto_recovery      boolean not null default true;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'salons_return_days_check') then
    alter table public.salons add constraint salons_return_days_check check (
      return_days_first between 7 and 365
      and (return_days_second is null or return_days_second between return_days_first + 1 and 730));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'salons_return_coupon_check') then
    alter table public.salons add constraint salons_return_coupon_check check (char_length(return_coupon) <= 140);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'salons_google_review_url_check') then
    alter table public.salons add constraint salons_google_review_url_check
      check (google_review_url ~ '^https://' and char_length(google_review_url) <= 500);
  end if;
end $$;

alter table public.appointments
  add column if not exists reminder_24h_at     timestamptz,
  add column if not exists reminder_2h_at      timestamptz,
  add column if not exists client_confirmed_at timestamptz,
  add column if not exists nps_sent_at         timestamptz;


-- novos tipos de aviso no app
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'novo', 'desmarcado', 'remarcado', 'teste',
  'lembrete', 'vaga', 'retorno', 'avaliacao', 'carrinho', 'nota_baixa'));

-- ---------------------------------------------------------------------
-- Fila de mensagens de WhatsApp (o dono vê o histórico)
-- ---------------------------------------------------------------------
create table if not exists public.message_outbox (
  id             bigint generated always as identity primary key,
  salon_id       uuid not null references public.salons(id) on delete cascade,
  client_id      uuid references public.clients(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete set null,
  kind           text not null check (kind in ('lembrete_24h', 'lembrete_2h', 'vaga', 'retorno', 'avaliacao', 'carrinho', 'teste')),
  phone          text not null check (phone ~ '^[0-9]{10,15}$'),
  body           text not null check (char_length(body) <= 1000),  -- {{link}} vira o endereço completo
  link_path      text check (link_path ~ '^/'),
  status         text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  error          text,
  attempts       int not null default 0,
  provider_id    text,
  created_at     timestamptz not null default now(),
  sent_at        timestamptz
);
create index if not exists message_outbox_pending_idx on public.message_outbox (created_at) where status in ('pending', 'sending');
create index if not exists message_outbox_salon_idx on public.message_outbox (salon_id, created_at desc);
alter table public.message_outbox enable row level security;
drop policy if exists "dono vê as mensagens" on public.message_outbox;
create policy "dono vê as mensagens" on public.message_outbox for select to authenticated
  using (public.is_salon_owner(salon_id));

-- Conexão do WhatsApp de cada salão (chaves fora da API pública)
create table if not exists private.salon_whatsapp (
  salon_id     uuid primary key references public.salons(id) on delete cascade,
  provider     text not null check (provider in ('zapi', 'meta')),
  config       jsonb not null,
  connected_at timestamptz not null default now()
);

-- Endereço do app (gravado pelo próprio servidor do app) e controle do relógio
create table if not exists private.app_settings (
  name  text primary key,
  value text not null
);
-- atendimentos de antes de hoje não recebem pesquisa atrasada
insert into private.app_settings (name, value) values ('automations_since', now()::text)
on conflict (name) do nothing;

-- ---------------------------------------------------------------------
-- Lista de espera
-- ---------------------------------------------------------------------
create table if not exists public.waitlist_entries (
  id               uuid primary key default gen_random_uuid(),
  salon_id         uuid not null references public.salons(id) on delete cascade,
  client_id        uuid not null references public.clients(id) on delete cascade,
  user_id          uuid references auth.users(id) on delete set null,
  service_id       uuid not null references public.services(id) on delete cascade,
  professional_id  uuid references public.professionals(id) on delete cascade,  -- vazio = qualquer um
  day              date not null,
  status           text not null default 'waiting' check (status in ('waiting', 'booked', 'cancelled', 'expired')),
  notified_count   int not null default 0,
  last_notified_at timestamptz,
  token            uuid not null default gen_random_uuid() unique,
  created_at       timestamptz not null default now(),
  unique (client_id, day, service_id)
);
create index if not exists waitlist_day_idx on public.waitlist_entries (salon_id, day) where status = 'waiting';
alter table public.waitlist_entries enable row level security;
drop policy if exists "equipe vê a lista de espera" on public.waitlist_entries;
create policy "equipe vê a lista de espera" on public.waitlist_entries for select to authenticated
  using (public.is_salon_member(salon_id));

-- ---------------------------------------------------------------------
-- Agendamento começado e não terminado
-- ---------------------------------------------------------------------
create table if not exists public.booking_drafts (
  id               uuid primary key default gen_random_uuid(),
  salon_id         uuid not null references public.salons(id) on delete cascade,
  service_id       uuid references public.services(id) on delete cascade,
  professional_id  uuid references public.professionals(id) on delete cascade,
  starts_at        timestamptz,
  name             text check (char_length(name) <= 80),
  phone            text not null check (phone ~ '^[0-9]{10,15}$'),
  user_id          uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  converted_at     timestamptz,
  recovery_sent_at timestamptz,
  unique (salon_id, phone)
);
create index if not exists booking_drafts_open_idx on public.booking_drafts (updated_at)
  where converted_at is null;
alter table public.booking_drafts enable row level security;  -- só pelas funções abaixo

-- Controle da campanha de retorno (uma mensagem por etapa por visita)
create table if not exists private.return_sends (
  client_id  uuid not null references public.clients(id) on delete cascade,
  last_visit date not null,
  stage      smallint not null,
  sent_at    timestamptz not null default now(),
  primary key (client_id, last_visit, stage)
);

-- =====================================================================
-- Fila: grava a mensagem de WhatsApp e o aviso no app do cliente
-- =====================================================================
create or replace function private.first_name(p_name text)
returns text language sql immutable as $$
  select coalesce(nullif(split_part(trim(coalesce(p_name, '')), ' ', 1), ''), 'tudo bem');
$$;

create or replace function private.queue_client_message(
  p_salon uuid, p_client uuid, p_appointment uuid, p_kind text,
  p_push_title text, p_text text, p_path text, p_user uuid default null
) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  c public.clients;
  v_notif_kind text := case when p_kind like 'lembrete%' then 'lembrete' else p_kind end;
begin
  select * into c from public.clients where id = p_client;
  if not found then return; end if;

  insert into public.message_outbox (salon_id, client_id, appointment_id, kind, phone, body, link_path)
  values (p_salon, p_client, p_appointment, p_kind, c.phone,
          left(p_text || case when p_path is not null then E'\n\n{{link}}' else '' end, 1000), p_path);

  -- cliente com conta no app: também recebe a notificação no celular
  if coalesce(c.user_id, p_user) is not null and v_notif_kind <> 'teste' then
    insert into public.notifications (user_id, salon_id, appointment_id, kind, title, body, url)
    values (coalesce(c.user_id, p_user), p_salon, p_appointment, v_notif_kind, left(p_push_title, 200), left(p_text, 300),
            coalesce(p_path, '/minha-conta'));
  end if;
end $$;

-- =====================================================================
-- 1. Lista de espera
-- =====================================================================
create or replace function public.join_waitlist(
  p_salon uuid, p_service uuid, p_professional uuid, p_day date, p_name text, p_phone text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s public.salons;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_today date;
  v_client public.clients;
  v_token uuid;
begin
  select * into s from public.salons where id = p_salon;
  if not found then raise exception 'Salão não encontrado'; end if;
  if not s.auto_waitlist then raise exception 'Este salão não usa lista de espera.'; end if;
  if not exists (select 1 from public.services where id = p_service and salon_id = s.id and active) then
    raise exception 'Serviço não encontrado';
  end if;
  if p_professional is not null and not exists (
    select 1 from public.professional_services ps join public.professionals p on p.id = ps.professional_id
     where ps.professional_id = p_professional and ps.service_id = p_service and p.salon_id = s.id and p.active
  ) then
    raise exception 'Este profissional não faz este serviço';
  end if;
  v_today := (now() at time zone s.timezone)::date;
  if p_day is null or p_day < v_today or p_day > v_today + 60 then
    raise exception 'Escolha um dia entre hoje e os próximos 60 dias';
  end if;
  if v_name is null or char_length(v_name) < 2 then raise exception 'Informe seu nome'; end if;
  if char_length(v_name) > 80 then raise exception 'Nome muito longo'; end if;
  if v_phone !~ '^55' then v_phone := '55' || v_phone; end if;
  if v_phone !~ '^55[0-9]{10,11}$' then
    raise exception 'Telefone inválido. Use DDD + número, ex.: 11 99999-9999';
  end if;

  insert into public.clients (salon_id, phone, name)
  values (s.id, v_phone, v_name)
  on conflict (salon_id, phone) do update set name = coalesce(public.clients.name, excluded.name)
  returning * into v_client;

  if (select count(*) from public.waitlist_entries w
       where w.client_id = v_client.id and w.status = 'waiting' and w.day >= v_today
         and not (w.day = p_day and w.service_id = p_service)) >= 3 then
    raise exception 'Você já está na lista de espera de 3 dias. Saia de uma para entrar em outra.';
  end if;

  insert into public.waitlist_entries (salon_id, client_id, user_id, service_id, professional_id, day)
  values (s.id, v_client.id, auth.uid(), p_service, p_professional, p_day)
  on conflict (client_id, day, service_id) do update
     set status = 'waiting', professional_id = excluded.professional_id,
         user_id = coalesce(excluded.user_id, public.waitlist_entries.user_id)
  returning token into v_token;
  return v_token;
end $$;

create or replace function public.leave_waitlist(p_token uuid)
returns void
language sql security definer set search_path = public as $$
  update public.waitlist_entries set status = 'cancelled' where token = p_token and status = 'waiting';
$$;

-- Avisa a lista de espera quando um horário vaga
create or replace function private.notify_waitlist(a public.appointments)
returns void
language plpgsql security definer set search_path = public, private as $$
declare
  s public.salons;
  v_day date;
  v_pro text;
  w record;
  v_count int := 0;
begin
  select * into s from public.salons where id = a.salon_id;
  if not found or not s.auto_waitlist then return; end if;
  if a.starts_at < now() + interval '30 minutes' then return; end if;
  v_day := (a.starts_at at time zone s.timezone)::date;
  select name into v_pro from public.professionals where id = a.professional_id;

  for w in
    select e.*, c.name as client_name, sv.name as service_name
      from public.waitlist_entries e
      join public.clients c on c.id = e.client_id
      join public.services sv on sv.id = e.service_id
     where e.salon_id = a.salon_id and e.day = v_day and e.status = 'waiting'
       and e.client_id <> a.client_id
       and (e.professional_id is null or e.professional_id = a.professional_id)
       and (e.last_notified_at is null or e.last_notified_at < now() - interval '15 minutes')
       and exists (select 1 from public.professional_services ps
                    where ps.professional_id = a.professional_id and ps.service_id = e.service_id)
     order by e.created_at
     limit 30
  loop
    -- o horário que vagou precisa caber o serviço que a pessoa quer
    if not exists (select 1 from public.available_slots(a.professional_id, w.service_id, v_day, v_day) x
                    where x.starts_at >= a.starts_at - interval '1 hour' and x.starts_at < a.ends_at) then
      continue;
    end if;
    perform private.queue_client_message(
      a.salon_id, w.client_id, null, 'vaga',
      'Abriu vaga: ' || private.when_text(a.starts_at, s.timezone),
      'Oi, ' || private.first_name(w.client_name) || '! Abriu uma vaga no ' || s.name || ': '
        || private.when_text(a.starts_at, s.timezone) || ' com ' || coalesce(v_pro, 'o profissional')
        || '. Você está na lista de espera de ' || w.service_name || ' para esse dia. Quem agendar primeiro garante o horário:',
      '/' || s.slug || '/agendar?servico=' || w.service_id || '&profissional=' || a.professional_id
        || '&dia=' || to_char(v_day, 'YYYY-MM-DD'),
      w.user_id);
    update public.waitlist_entries set notified_count = notified_count + 1, last_notified_at = now() where id = w.id;
    v_count := v_count + 1;
  end loop;
end $$;

-- =====================================================================
-- Gatilhos na agenda: lista de espera, rascunho concluído, nota baixa
-- =====================================================================
create or replace function private.appointment_automation_trigger()
returns trigger
language plpgsql security definer set search_path = public, private as $$
declare
  v_tz text;
  v_phone text;
begin
  begin
    if tg_op = 'INSERT' then
      select timezone into v_tz from public.salons where id = new.salon_id;
      select phone into v_phone from public.clients where id = new.client_id;
      -- marcou: sai da lista de espera daquele dia e o rascunho conta como concluído
      update public.waitlist_entries set status = 'booked'
       where client_id = new.client_id and status = 'waiting'
         and day = (new.starts_at at time zone v_tz)::date;
      update public.booking_drafts set converted_at = now()
       where salon_id = new.salon_id and phone = v_phone and converted_at is null;
    elsif old.status = 'confirmed' and new.status = 'cancelled' then
      perform private.notify_waitlist(new);
    end if;
  exception when others then
    raise warning 'automação do agendamento % falhou: %', new.id, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists appointments_automation on public.appointments;
create trigger appointments_automation
  after insert or update of status on public.appointments
  for each row execute function private.appointment_automation_trigger();

-- Nota baixa: alerta privado para os donos
create or replace function private.review_alert_trigger()
returns trigger
language plpgsql security definer set search_path = public, private as $$
declare
  v_client text;
  v_pro text;
  v_low int := least(new.salon_rating, new.professional_rating);
begin
  begin
    if v_low <= 3 then
      select coalesce(nullif(trim(name), ''), phone) into v_client from public.clients where id = new.client_id;
      select name into v_pro from public.professionals where id = new.professional_id;
      insert into public.notifications (user_id, salon_id, appointment_id, kind, title, body, url)
      select m.user_id, new.salon_id, new.appointment_id, 'nota_baixa',
             left('Nota baixa: ' || coalesce(v_client, 'cliente') || ' deu ' || v_low || '★', 200),
             left('Salão ' || new.salon_rating || '★ · ' || coalesce(v_pro, 'profissional') || ' ' || new.professional_rating || '★'
                  || coalesce(' · "' || new.comment || '"', '') || ' · Fale com o cliente antes que vire avaliação pública.', 300),
             '/painel/avaliacoes'
        from public.salon_members m
       where m.salon_id = new.salon_id and m.role = 'owner';
    end if;
  exception when others then
    raise warning 'alerta da avaliação % falhou: %', new.id, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists reviews_alert on public.reviews;
create trigger reviews_alert after insert on public.reviews
  for each row execute function private.review_alert_trigger();

-- =====================================================================
-- 2. Cliente confirma presença pelo link do lembrete
-- =====================================================================
create or replace function public.confirm_by_token(p_token uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  a public.appointments;
begin
  select * into a from public.appointments where manage_token = p_token for update;
  if not found then raise exception 'Agendamento não encontrado'; end if;
  if a.status <> 'confirmed' or a.starts_at < now() then raise exception 'Este agendamento não está mais ativo'; end if;
  update public.appointments set client_confirmed_at = coalesce(client_confirmed_at, now()) where id = a.id;
end $$;

create or replace function public.confirmation_by_token(p_token uuid)
returns timestamptz
language sql stable security definer set search_path = public as $$
  select client_confirmed_at from public.appointments where manage_token = p_token;
$$;

-- =====================================================================
-- 5. Rascunho de agendamento (chamado pela tela de agendar)
-- =====================================================================
create or replace function public.save_booking_draft(
  p_salon uuid, p_service uuid, p_professional uuid, p_starts_at timestamptz, p_name text, p_phone text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if v_phone !~ '^55' then v_phone := '55' || v_phone; end if;
  if v_phone !~ '^55[0-9]{10,11}$' then return; end if;
  -- contra abuso: só guarda para quem está logado ou já é cliente do salão
  if auth.uid() is null and not exists (select 1 from public.clients where salon_id = p_salon and phone = v_phone) then
    return;
  end if;
  if not exists (select 1 from public.services where id = p_service and salon_id = p_salon) then return; end if;

  insert into public.booking_drafts (salon_id, service_id, professional_id, starts_at, name, phone, user_id)
  values (p_salon, p_service, p_professional, p_starts_at, left(nullif(trim(p_name), ''), 80), v_phone, auth.uid())
  on conflict (salon_id, phone) do update
     set service_id = excluded.service_id, professional_id = excluded.professional_id,
         starts_at = excluded.starts_at, name = coalesce(excluded.name, public.booking_drafts.name),
         user_id = coalesce(excluded.user_id, public.booking_drafts.user_id),
         updated_at = now(), converted_at = null,
         created_at = case when public.booking_drafts.converted_at is not null then now()
                           else public.booking_drafts.created_at end;
end $$;

-- =====================================================================
-- O relógio: roda a cada 5 minutos (pg_cron) e quando o app chama
-- =====================================================================
create or replace function private.run_automations()
returns void
language plpgsql security definer set search_path = public, private as $$
declare
  r record;
  v_local timestamp;
  v_days int;
  v_stage smallint;
  v_client uuid;
  v_since timestamptz;
begin
  select coalesce(max(value)::timestamptz, now()) into v_since from private.app_settings where name = 'automations_since';

  -- ---------- lembretes 24h ----------
  for r in
    select a.id, a.salon_id, a.client_id, a.starts_at, a.manage_token, a.client_confirmed_at,
           s.name as salon_name, s.slug, s.timezone, c.name as client_name, sv.name as service_name, p.name as pro_name
      from public.appointments a
      join public.salons s on s.id = a.salon_id and s.auto_reminders
      join public.clients c on c.id = a.client_id
      join public.services sv on sv.id = a.service_id
      join public.professionals p on p.id = a.professional_id
     where a.status = 'confirmed' and a.payment_status is distinct from 'pending'
       and a.reminder_24h_at is null
       and a.starts_at <= now() + interval '24 hours' and a.starts_at > now() + interval '3 hours'
       and a.created_at < a.starts_at - interval '12 hours'
       and extract(hour from now() at time zone s.timezone) between 8 and 21
     limit 300
  loop
    update public.appointments set reminder_24h_at = now() where id = r.id and reminder_24h_at is null;
    if not found then continue; end if;
    if r.client_confirmed_at is not null then continue; end if;
    perform private.queue_client_message(
      r.salon_id, r.client_id, r.id, 'lembrete_24h',
      'Lembrete: ' || r.service_name || ' ' || private.when_text(r.starts_at, r.timezone),
      'Oi, ' || private.first_name(r.client_name) || '! Passando para lembrar do seu horário no ' || r.salon_name || ': '
        || r.service_name || ' com ' || r.pro_name || ', ' || private.when_text(r.starts_at, r.timezone)
        || '. Toque no link para CONFIRMAR sua presença ou REAGENDAR:',
      '/' || r.slug || '/agendamento/' || r.manage_token || '?lembrete=1');
  end loop;

  -- ---------- lembretes 2h ----------
  for r in
    select a.id, a.salon_id, a.client_id, a.starts_at, a.manage_token, a.client_confirmed_at,
           s.name as salon_name, s.slug, s.timezone, s.address, c.name as client_name, sv.name as service_name, p.name as pro_name
      from public.appointments a
      join public.salons s on s.id = a.salon_id and s.auto_reminders
      join public.clients c on c.id = a.client_id
      join public.services sv on sv.id = a.service_id
      join public.professionals p on p.id = a.professional_id
     where a.status = 'confirmed' and a.payment_status is distinct from 'pending'
       and a.reminder_2h_at is null
       and a.starts_at <= now() + interval '2 hours' and a.starts_at > now() + interval '20 minutes'
       and a.created_at < a.starts_at - interval '3 hours'
     limit 300
  loop
    update public.appointments set reminder_2h_at = now() where id = r.id and reminder_2h_at is null;
    if not found then continue; end if;
    perform private.queue_client_message(
      r.salon_id, r.client_id, r.id, 'lembrete_2h',
      'Daqui a pouco: ' || r.service_name || ' às ' || to_char(r.starts_at at time zone r.timezone, 'HH24:MI'),
      'Oi, ' || private.first_name(r.client_name) || '! Seu horário no ' || r.salon_name || ' é daqui a pouco, às '
        || to_char(r.starts_at at time zone r.timezone, 'HH24:MI') || ', com ' || r.pro_name || '.'
        || coalesce(' Endereço: ' || r.address || '.', '')
        || case when r.client_confirmed_at is null then ' Toque no link para CONFIRMAR que você vem:' else ' Te esperamos!' end,
      '/' || r.slug || '/agendamento/' || r.manage_token || '?lembrete=1');
  end loop;

  -- ---------- pesquisa pós-atendimento ----------
  for r in
    select a.id, a.salon_id, a.client_id, a.manage_token, s.name as salon_name, s.slug,
           c.name as client_name, p.name as pro_name
      from public.appointments a
      join public.salons s on s.id = a.salon_id and s.auto_nps
      join public.clients c on c.id = a.client_id
      join public.professionals p on p.id = a.professional_id
     where a.status = 'completed' and a.nps_sent_at is null
       and a.ends_at < now() - interval '1 hour' and a.ends_at > greatest(now() - interval '3 days', v_since)
       and not exists (select 1 from public.reviews rv where rv.appointment_id = a.id)
       and extract(hour from now() at time zone s.timezone) between 9 and 21
     limit 300
  loop
    update public.appointments set nps_sent_at = now() where id = r.id and nps_sent_at is null;
    if not found then continue; end if;
    perform private.queue_client_message(
      r.salon_id, r.client_id, r.id, 'avaliacao',
      'Como foi seu atendimento?',
      'Oi, ' || private.first_name(r.client_name) || '! Obrigado pela visita ao ' || r.salon_name
        || '. Como foi seu atendimento com ' || r.pro_name || '? Dê uma nota de 1 a 5, leva 10 segundos:',
      '/' || r.slug || '/agendamento/' || r.manage_token || '?avaliar=1#avaliar');
  end loop;

  -- ---------- agendamento abandonado ----------
  for r in
    select d.id, d.salon_id, d.phone, d.name, d.user_id, d.service_id, d.professional_id, s.name as salon_name, s.slug,
           sv.name as service_name, c.id as client_id
      from public.booking_drafts d
      join public.salons s on s.id = d.salon_id and s.auto_recovery
      join public.services sv on sv.id = d.service_id
      left join public.clients c on c.salon_id = d.salon_id and c.phone = d.phone
     where d.converted_at is null
       and d.updated_at < now() - interval '30 minutes' and d.updated_at > now() - interval '6 hours'
       and (d.recovery_sent_at is null or d.recovery_sent_at < now() - interval '7 days')
       and extract(hour from now() at time zone s.timezone) between 8 and 21
     limit 200
  loop
    update public.booking_drafts set recovery_sent_at = now() where id = r.id;
    v_client := r.client_id;
    -- quem ainda não é cliente do salão vira cadastro agora (mesmo telefone do rascunho)
    if v_client is null then
      insert into public.clients (salon_id, phone, name) values (r.salon_id, r.phone, r.name)
      on conflict (salon_id, phone) do update set name = coalesce(public.clients.name, excluded.name)
      returning id into v_client;
    end if;
    perform private.queue_client_message(
      r.salon_id, v_client, null, 'carrinho',
      'Seu horário ficou pela metade',
      'Oi, ' || private.first_name(r.name) || '! Vimos que você começou a agendar ' || r.service_name || ' no '
        || r.salon_name || ' e não terminou. Ficou alguma dúvida? Ainda temos horários livres, é só tocar no link para concluir:',
      '/' || r.slug || '/agendar?servico=' || r.service_id || coalesce('&profissional=' || r.professional_id, ''),
      r.user_id);
  end loop;

  -- ---------- campanha de retorno (uma vez por hora já basta) ----------
  if not exists (select 1 from private.app_settings where name = 'return_last_run'
                    and value::timestamptz > now() - interval '1 hour') then
    insert into private.app_settings (name, value) values ('return_last_run', now()::text)
    on conflict (name) do update set value = excluded.value;

    for r in
      with last_visit as (
        select a.client_id, max(a.starts_at) as at
          from public.appointments a
         where a.status in ('completed', 'confirmed') and a.starts_at < now()
         group by a.client_id
      )
      select c.id as client_id, c.salon_id, c.name as client_name, lv.at as last_at,
             s.name as salon_name, s.slug, s.timezone, s.return_days_first, s.return_days_second, s.return_coupon,
             (select a.service_id from public.appointments a where a.client_id = c.id and a.starts_at = lv.at limit 1) as service_id
        from public.clients c
        join public.salons s on s.id = c.salon_id and s.auto_return
        join last_visit lv on lv.client_id = c.id
       where c.accepts_marketing
         and extract(hour from now() at time zone s.timezone) between 10 and 19
         and lv.at < now() - make_interval(days => s.return_days_first)
         -- não chama quem sumiu há muito tempo de uma vez só ao ligar a campanha
         and lv.at > now() - make_interval(days => coalesce(s.return_days_second, s.return_days_first) + 20)
         and not exists (select 1 from public.appointments f where f.client_id = c.id and f.status = 'confirmed' and f.starts_at > now())
       limit 300
    loop
      v_days := floor(extract(epoch from now() - r.last_at) / 86400)::int;
      v_stage := case when r.return_days_second is not null and v_days >= r.return_days_second then 2
                      when v_days < r.return_days_first + 20 then 1 else 0 end;
      if v_stage = 0 then continue; end if;
      insert into private.return_sends (client_id, last_visit, stage)
      values (r.client_id, (r.last_at at time zone r.timezone)::date, v_stage)
      on conflict do nothing;
      if not found then continue; end if;
      perform private.queue_client_message(
        r.salon_id, r.client_id, null, 'retorno',
        'Saudade de você no ' || r.salon_name,
        'Oi, ' || private.first_name(r.client_name) || '! Já faz ' || v_days || ' dias desde a sua última visita ao '
          || r.salon_name || '. Que tal marcar o próximo horário?'
          || coalesce(' 🎁 Presente para você: ' || nullif(trim(r.return_coupon), '') || '.', '')
          || ' Agende pelo link:',
        '/' || r.slug || '/agendar' || coalesce('?servico=' || r.service_id, ''));
    end loop;
  end if;

  -- ---------- limpeza ----------
  update public.waitlist_entries w set status = 'expired'
    from public.salons s
   where s.id = w.salon_id and w.status = 'waiting' and w.day < (now() at time zone s.timezone)::date;
  update public.message_outbox set status = 'pending'
   where status = 'sending' and created_at < now() - interval '10 minutes' and attempts < 3;
  update public.message_outbox set status = 'failed', error = coalesce(error, 'Não saiu depois de 3 tentativas')
   where status in ('pending', 'sending') and created_at < now() - interval '6 hours';
end $$;

-- Chamado pelo pg_cron: roda as automações e acorda o app para enviar
create or replace function private.cron_tick()
returns void
language plpgsql security definer set search_path = public, private as $$
declare
  v_url text;
begin
  perform private.run_automations();
  select value into v_url from private.app_settings where name = 'app_url';
  if v_url is not null
     and (exists (select 1 from public.message_outbox where status = 'pending')
          or exists (select 1 from public.notifications where push_state = 'pending')) then
    begin
      execute 'select net.http_get($1)' using v_url || '/api/automacoes';
    exception when others then
      raise warning 'não deu para chamar o app: %', sqlerrm;
    end;
  end if;
end $$;

-- =====================================================================
-- Funções do servidor do app (usam o mesmo segredo dos avisos)
-- =====================================================================
create or replace function public.server_run_automations(p_secret text, p_app_url text default null)
returns void
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_push_secret(p_secret);
  if p_app_url ~ '^https://[a-z0-9.-]+$' then
    insert into private.app_settings (name, value) values ('app_url', p_app_url)
    on conflict (name) do update set value = excluded.value;
  end if;
  -- no máximo uma rodada por minuto (pg_cron já roda a cada 5)
  if exists (select 1 from private.app_settings where name = 'last_run' and value::timestamptz > now() - interval '1 minute') then
    return;
  end if;
  insert into private.app_settings (name, value) values ('last_run', now()::text)
  on conflict (name) do update set value = excluded.value;
  perform private.run_automations();
end $$;

-- Pega até 50 mensagens para enviar, com a conexão de WhatsApp do salão
create or replace function public.server_whatsapp_outbox(p_secret text)
returns table (id bigint, salon_id uuid, salon_name text, phone text, body text, link_path text, kind text,
               provider text, config jsonb)
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_push_secret(p_secret);
  return query
    with taken as (
      update public.message_outbox m set status = 'sending', attempts = m.attempts + 1
       where m.id in (select x.id from public.message_outbox x
                       where x.status = 'pending' order by x.id limit 50 for update skip locked)
      returning m.id, m.salon_id, m.phone, m.body, m.link_path, m.kind
    )
    select t.id, t.salon_id, s.name, t.phone, t.body, t.link_path, t.kind, w.provider, w.config
      from taken t
      join public.salons s on s.id = t.salon_id
      left join private.salon_whatsapp w on w.salon_id = t.salon_id;
end $$;

create or replace function public.server_whatsapp_result(
  p_secret text, p_id bigint, p_status text, p_error text default null, p_provider_id text default null
) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_push_secret(p_secret);
  update public.message_outbox
     set status = case when p_status = 'failed' and attempts < 3 then 'pending' else p_status end,
         error = left(p_error, 300), provider_id = left(p_provider_id, 120),
         sent_at = case when p_status = 'sent' then now() else sent_at end
   where id = p_id and p_status in ('sent', 'failed', 'skipped');
end $$;

-- =====================================================================
-- Funções do dono: conectar o WhatsApp e mandar teste
-- =====================================================================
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
  else
    raise exception 'Escolha o provedor do WhatsApp.';
  end if;
  insert into private.salon_whatsapp (salon_id, provider, config) values (p_salon, p_provider, p_config)
  on conflict (salon_id) do update set provider = excluded.provider, config = excluded.config, connected_at = now();
end $$;

create or replace function public.remove_salon_whatsapp(p_salon uuid)
returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if not public.is_salon_owner(p_salon) then raise exception 'Só o dono pode desconectar o WhatsApp.'; end if;
  delete from private.salon_whatsapp where salon_id = p_salon;
end $$;

-- Mostra só se está conectado (nunca devolve o token)
create or replace function public.salon_whatsapp_status(p_salon uuid)
returns table (provider text, connected_at timestamptz, label text)
language plpgsql stable security definer set search_path = public, private as $$
begin
  if not public.is_salon_owner(p_salon) then return; end if;
  return query
    select w.provider, w.connected_at,
           case when w.provider = 'zapi' then 'Instância ' || left(w.config->>'instance', 6) || '…'
                else 'Número ' || (w.config->>'phone_number_id') end
      from private.salon_whatsapp w where w.salon_id = p_salon;
end $$;

create or replace function public.queue_test_whatsapp(p_salon uuid, p_phone text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_name text;
begin
  if not public.is_salon_owner(p_salon) then raise exception 'Só o dono pode mandar teste.'; end if;
  if v_phone !~ '^55' then v_phone := '55' || v_phone; end if;
  if v_phone !~ '^55[0-9]{10,11}$' then raise exception 'WhatsApp inválido para o teste.'; end if;
  select name into v_name from public.salons where id = p_salon;
  insert into public.message_outbox (salon_id, kind, phone, body)
  values (p_salon, 'teste', v_phone, 'Teste do ' || v_name || ': as mensagens automáticas estão funcionando ✅');
end $$;

-- =====================================================================
-- Permissões
-- =====================================================================
revoke all on function private.first_name(text) from public;
revoke all on function private.queue_client_message(uuid, uuid, uuid, text, text, text, text, uuid) from public;
revoke all on function private.notify_waitlist(public.appointments) from public;
revoke all on function private.appointment_automation_trigger() from public;
revoke all on function private.review_alert_trigger() from public;
revoke all on function private.run_automations() from public;
revoke all on function private.cron_tick() from public;

grant execute on function public.join_waitlist(uuid, uuid, uuid, date, text, text) to anon, authenticated;
grant execute on function public.leave_waitlist(uuid) to anon, authenticated;
grant execute on function public.confirm_by_token(uuid) to anon, authenticated;
grant execute on function public.confirmation_by_token(uuid) to anon, authenticated;
grant execute on function public.save_booking_draft(uuid, uuid, uuid, timestamptz, text, text) to anon, authenticated;
grant execute on function public.server_run_automations(text, text) to anon, authenticated;
grant execute on function public.server_whatsapp_outbox(text) to anon, authenticated;
grant execute on function public.server_whatsapp_result(text, bigint, text, text, text) to anon, authenticated;
revoke execute on function public.save_salon_whatsapp(uuid, text, jsonb) from public, anon;
revoke execute on function public.remove_salon_whatsapp(uuid) from public, anon;
revoke execute on function public.salon_whatsapp_status(uuid) from public, anon;
revoke execute on function public.queue_test_whatsapp(uuid, text) from public, anon;
grant execute on function public.save_salon_whatsapp(uuid, text, jsonb) to authenticated;
grant execute on function public.remove_salon_whatsapp(uuid) to authenticated;
grant execute on function public.salon_whatsapp_status(uuid) to authenticated;
grant execute on function public.queue_test_whatsapp(uuid, text) to authenticated;

-- =====================================================================
-- Auditoria: as marcas internas dos lembretes não viram registro
-- =====================================================================
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  r jsonb := coalesce(n, o);
  v_salon uuid;
  v_uid uuid := auth.uid();
  v_label text;
  v_kind text;
  v_details jsonb;
  k text;
  ch_before jsonb := '{}'::jsonb;
  ch_after jsonb := '{}'::jsonb;
begin
  -- descobre o salão da linha
  if tg_table_name = 'salons' then v_salon := (r->>'id')::uuid;
  elsif r ? 'salon_id' then v_salon := (r->>'salon_id')::uuid;
  elsif r ? 'professional_id' then select salon_id into v_salon from professionals where id = (r->>'professional_id')::uuid;
  elsif r ? 'client_package_id' then select salon_id into v_salon from client_packages where id = (r->>'client_package_id')::uuid;
  elsif r ? 'package_id' then select salon_id into v_salon from packages where id = (r->>'package_id')::uuid;
  end if;

  -- o que mudou (sem campos internos)
  n := n - array['manage_token', 'reminder_24h_at', 'reminder_2h_at', 'nps_sent_at']; o := o - array['manage_token', 'reminder_24h_at', 'reminder_2h_at', 'nps_sent_at'];
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(n) loop
      if (o->k) is distinct from (n->k) then
        ch_before := ch_before || jsonb_build_object(k, o->k);
        ch_after := ch_after || jsonb_build_object(k, n->k);
      end if;
    end loop;
    if ch_after = '{}'::jsonb then return null; end if;
    v_details := jsonb_build_object('antes', ch_before, 'depois', ch_after);
  elsif tg_op = 'INSERT' then v_details := jsonb_build_object('depois', n);
  else v_details := jsonb_build_object('antes', o);
  end if;

  -- quem fez
  if v_uid is null then
    v_kind := 'sistema'; v_label := case when tg_table_name in ('appointments', 'clients', 'reviews') then 'Cliente pelo link' else 'Sistema' end;
  else
    select case when m.role = 'owner' then 'dono' else 'equipe' end,
           coalesce(p.name, u.raw_user_meta_data->>'full_name', u.email, 'Equipe')
             || case when m.role = 'owner' then ' (dono)' else '' end
      into v_kind, v_label
      from salon_members m
      left join professionals p on p.id = m.professional_id
      left join auth.users u on u.id = m.user_id
     where m.salon_id = v_salon and m.user_id = v_uid;
    if v_kind is null then
      select 'cliente', 'Cliente ' || coalesce(c.name, c.phone) into v_kind, v_label
        from clients c where c.salon_id = v_salon and c.user_id = v_uid limit 1;
    end if;
    if v_kind is null then
      select 'cliente', coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', u.email, 'Usuário')
        into v_kind, v_label from auth.users u where u.id = v_uid;
    end if;
  end if;

  insert into audit_logs (salon_id, actor_id, actor_label, actor_kind, action, entity, entity_id, details)
  values (
    v_salon, v_uid, coalesce(v_label, 'Sistema'), coalesce(v_kind, 'sistema'),
    case tg_op when 'INSERT' then 'criou' when 'UPDATE' then 'alterou' else 'apagou' end,
    tg_table_name,
    coalesce(r->>'id', r->>'code', r->>'user_id'),
    v_details
  );
  return null;
end $$;

-- =====================================================================
-- Relógio de 5 em 5 minutos (pg_cron + pg_net, gratuitos no Supabase)
-- =====================================================================
do $$
begin
  begin
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
  exception when others then
    raise notice 'Ative pg_cron e pg_net em Database > Extensions e rode este arquivo de novo: %', sqlerrm;
    return;
  end;
  perform cron.schedule('agenda-automacoes', '*/5 * * * *', 'select private.cron_tick()');
end $$;
