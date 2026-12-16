-- =====================================================================
-- Expediente diferente num dia só (ex.: 24/12 das 03:00 às 23:59).
-- A tabela working_day_overrides guarda, por profissional e data, os
-- períodos de trabalho daquele dia. Quando existe pelo menos um período
-- para a data, ele SUBSTITUI o horário fixo da semana só naquele dia;
-- nas outras datas nada muda. (Para não trabalhar num dia, continua sendo
-- "Ausências".)
-- As funções de horários livres e de marcar passam a usar
-- public.work_periods(profissional, dia), que já escolhe entre a exceção
-- e o horário da semana.
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================

create table if not exists public.working_day_overrides (
  id              uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals(id) on delete cascade,
  day             date not null,
  start_time      time not null,
  end_time        time not null,
  created_at      timestamptz not null default now(),
  check (end_time > start_time)
);
create index if not exists working_day_overrides_pro_day on public.working_day_overrides (professional_id, day);

alter table public.working_day_overrides enable row level security;

drop policy if exists "expediente do dia é público" on public.working_day_overrides;
create policy "expediente do dia é público" on public.working_day_overrides
  for select using (true);
drop policy if exists "dono ou o próprio profissional edita expediente do dia" on public.working_day_overrides;
create policy "dono ou o próprio profissional edita expediente do dia" on public.working_day_overrides
  for all using (
    exists (select 1 from public.professionals p where p.id = professional_id
            and (public.is_salon_owner(p.salon_id) or public.my_professional_id(p.salon_id) = p.id))
  ) with check (
    exists (select 1 from public.professionals p where p.id = professional_id
            and (public.is_salon_owner(p.salon_id) or public.my_professional_id(p.salon_id) = p.id))
  );

-- aparece na Auditoria como os outros cadastros
drop trigger if exists audit_working_day_overrides on public.working_day_overrides;
create trigger audit_working_day_overrides after insert or update or delete on public.working_day_overrides
  for each row execute function public.audit_row();

-- Períodos de trabalho de um profissional numa data (no fuso do salão):
-- a exceção do dia, se houver; senão, o horário fixo daquele dia da semana.
create or replace function public.work_periods(p_professional uuid, p_day date)
returns table (start_time time, end_time time)
language sql stable security definer set search_path = public as $$
  select o.start_time, o.end_time
    from public.working_day_overrides o
   where o.professional_id = p_professional and o.day = p_day
  union all
  select w.start_time, w.end_time
    from public.working_hours w
   where w.professional_id = p_professional
     and w.weekday = extract(dow from p_day)::int
     and not exists (select 1 from public.working_day_overrides o
                      where o.professional_id = p_professional and o.day = p_day)
$$;
revoke all on function public.work_periods(uuid, date) from public;
grant execute on function public.work_periods(uuid, date) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Marcar: confere o horário pelo expediente do dia (exceção ou semana)
-- (igual à versão atual, só muda a conferência do expediente)
-- ---------------------------------------------------------------------
create or replace function public._insert_appointment(
  p_professional uuid, p_service uuid, p_starts_at timestamptz, p_client uuid, p_source text
) returns public.appointments
language plpgsql security definer set search_path = public as $$
declare
  prof public.professionals;
  svc public.services;
  ps public.professional_services;
  tz text;
  v_end timestamptz;
  local_start timestamp;
  local_end timestamp;
  v_appt public.appointments;
begin
  select * into prof from public.professionals where id = p_professional and active;
  if not found then raise exception 'Profissional não encontrado'; end if;
  select * into svc from public.services where id = p_service and salon_id = prof.salon_id and active;
  if not found then raise exception 'Serviço não encontrado'; end if;
  select * into ps from public.professional_services
   where professional_id = prof.id and service_id = svc.id;
  if not found then raise exception 'Este profissional não faz este serviço'; end if;

  v_end := p_starts_at + make_interval(mins => coalesce(ps.duration_min, svc.duration_min));

  if p_starts_at < now() then raise exception 'Este horário já passou'; end if;
  if v_end > public.booking_open_until(prof.id) then
    raise exception 'A agenda para esta data ainda não foi aberta';
  end if;

  select timezone into tz from public.salons where id = prof.salon_id;
  local_start := p_starts_at at time zone tz;
  local_end   := v_end at time zone tz;
  if local_start::date <> local_end::date or not exists (
    select 1 from public.work_periods(prof.id, local_start::date) w
     where w.start_time <= local_start::time
       and w.end_time   >= local_end::time
  ) then
    raise exception 'Fora do horário de atendimento';
  end if;

  if exists (select 1 from public.time_blocks b where b.professional_id = prof.id
               and b.starts_at < v_end and b.ends_at > p_starts_at) then
    raise exception 'Horário indisponível';
  end if;

  -- reservas sem sinal pago que venceram não seguram mais o horário
  update public.appointments
     set status = 'cancelled', cancelled_at = now(),
         cancel_reason = 'Sinal não foi pago a tempo', payment_status = 'expired'
   where professional_id = prof.id and status = 'confirmed'
     and payment_status = 'pending' and hold_expires_at < now()
     and starts_at < v_end and ends_at > p_starts_at;

  begin
    insert into public.appointments
      (salon_id, professional_id, client_id, service_id, starts_at, ends_at, price_cents, source)
    values
      (prof.salon_id, prof.id, p_client, svc.id, p_starts_at, v_end,
       coalesce(ps.price_cents, svc.price_cents), p_source)
    returning * into v_appt;
  exception when exclusion_violation then
    raise exception 'Esse horário acabou de ser ocupado. Escolha outro.';
  end;
  return v_appt;
end $$;
revoke execute on function public._insert_appointment(uuid, uuid, timestamptz, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Horários livres de um serviço (link do cliente)
-- ---------------------------------------------------------------------
create or replace function public.available_slots(p_professional uuid, p_service uuid, p_from date, p_to date)
returns table (starts_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  prof public.professionals;
  tz text;
  v_dur int;
  v_open_until timestamptz;
begin
  select * into prof from public.professionals where id = p_professional and active;
  if not found then return; end if;

  select coalesce(ps.duration_min, s.duration_min) into v_dur
    from public.professional_services ps
    join public.services s on s.id = ps.service_id and s.active
   where ps.professional_id = prof.id and ps.service_id = p_service;
  if v_dur is null then return; end if;

  select timezone into tz from public.salons where id = prof.salon_id;
  v_open_until := public.booking_open_until(prof.id);
  if p_to - p_from > 62 then p_to := p_from + 62; end if;

  return query
  with days as (
    select d::date as day from generate_series(p_from, p_to, interval '1 day') d
  ),
  candidates as (
    select (gs at time zone tz) as s
      from days
      cross join lateral public.work_periods(prof.id, days.day) w
      cross join lateral generate_series(
        days.day + w.start_time,
        days.day + w.end_time - make_interval(mins => v_dur),
        make_interval(mins => prof.slot_step_min)
      ) gs
  )
  select c.s
    from candidates c
   where c.s > now()
     and c.s + make_interval(mins => v_dur) <= v_open_until
     and not exists (
       select 1 from public.appointments a
        where a.professional_id = prof.id and a.status = 'confirmed'
          and not (a.payment_status is not distinct from 'pending' and a.hold_expires_at < now())
          and a.starts_at < c.s + make_interval(mins => v_dur) and a.ends_at > c.s
     )
     and not exists (
       select 1 from public.time_blocks b
        where b.professional_id = prof.id
          and b.starts_at < c.s + make_interval(mins => v_dur) and b.ends_at > c.s
     )
   order by c.s;
end $$;

-- ---------------------------------------------------------------------
-- Horários livres para vários serviços seguidos (link guiado e combo)
-- ---------------------------------------------------------------------
create or replace function public.available_visit_slots(
  p_professional uuid, p_services uuid[], p_from date, p_to date
)
returns table (starts_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  prof public.professionals;
  tz text;
  v_dur int;
  v_found int;
  v_open_until timestamptz;
begin
  if p_services is null or cardinality(p_services) < 1 or cardinality(p_services) > 4 then return; end if;

  select * into prof from public.professionals where id = p_professional and active;
  if not found then return; end if;

  select sum(coalesce(ps.duration_min, s.duration_min)), count(*)
    into v_dur, v_found
    from unnest(p_services) as x(service_id)
    join public.professional_services ps on ps.professional_id = prof.id and ps.service_id = x.service_id
    join public.services s on s.id = ps.service_id and s.active;
  if v_dur is null or v_found <> cardinality(p_services) then return; end if;

  select timezone into tz from public.salons where id = prof.salon_id;
  v_open_until := public.booking_open_until(prof.id);
  if p_to - p_from > 62 then p_to := p_from + 62; end if;

  return query
  with days as (
    select d::date as day from generate_series(p_from, p_to, interval '1 day') d
  ),
  candidates as (
    select (gs at time zone tz) as s
      from days
      cross join lateral public.work_periods(prof.id, days.day) w
      cross join lateral generate_series(
        days.day + w.start_time,
        days.day + w.end_time - make_interval(mins => v_dur),
        make_interval(mins => prof.slot_step_min)
      ) gs
  )
  select c.s
    from candidates c
   where c.s > now()
     and c.s + make_interval(mins => v_dur) <= v_open_until
     and not exists (
       select 1 from public.appointments a
        where a.professional_id = prof.id and a.status = 'confirmed'
          and not (a.payment_status is not distinct from 'pending' and a.hold_expires_at < now())
          and a.starts_at < c.s + make_interval(mins => v_dur) and a.ends_at > c.s
     )
     and not exists (
       select 1 from public.time_blocks b
        where b.professional_id = prof.id
          and b.starts_at < c.s + make_interval(mins => v_dur) and b.ends_at > c.s
     )
   order by c.s;
end $$;
revoke all on function public.available_visit_slots(uuid, uuid[], date, date) from public;
grant execute on function public.available_visit_slots(uuid, uuid[], date, date) to anon, authenticated;
