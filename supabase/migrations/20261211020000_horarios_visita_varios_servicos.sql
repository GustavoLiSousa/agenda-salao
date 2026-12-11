-- Vários serviços seguidos com o mesmo profissional (atendimento guiado e combo).
-- available_slots só devolve inícios na "grade" do profissional (slot_step_min).
-- Com grade de 60 min e Corte de 30 min, a Barba logo em seguida começaria às
-- :30, que nunca está na grade: o cliente via "todos os horários reservados"
-- em todos os dias. Esta função devolve os inícios (na grade) em que a visita
-- inteira cabe, um serviço logo depois do outro.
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
      join public.working_hours w
        on w.professional_id = prof.id
       and w.weekday = extract(dow from days.day)::int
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
