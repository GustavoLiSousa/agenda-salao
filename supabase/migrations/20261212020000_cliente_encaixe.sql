-- =====================================================================
-- Cliente encaixe: atendimento combinado direto entre profissional e
-- cliente, sem horário marcado. Entra como "atendido" para contar no dia,
-- no faturamento e na comissão, mas NÃO ocupa vaga: os horários livres
-- (link, assistente, agenda) só olham atendimentos com status 'confirmed'.
-- =====================================================================

alter table public.appointments
  add column if not exists walk_in boolean not null default false;

-- Lança um encaixe. Só para hoje ou dias que já passaram.
-- Hoje: fica com a hora do lançamento. Dia passado: meio-dia daquele dia.
create or replace function public.log_walk_in(
  p_professional uuid,
  p_service uuid,
  p_day date,
  p_name text,
  p_phone text,
  p_price_cents int default null,
  p_notes text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  prof public.professionals;
  svc public.services;
  ps public.professional_services;
  v_tz text;
  v_today date;
  v_start timestamptz;
  v_price int;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_client public.clients;
  v_id uuid;
begin
  select * into prof from public.professionals where id = p_professional;
  if not found then raise exception 'Profissional não encontrado'; end if;
  if not coalesce(public.is_salon_owner(prof.salon_id)
                  or public.my_professional_id(prof.salon_id) = prof.id
                  or public.has_permission(prof.salon_id, 'agenda_equipe'), false) then
    raise exception 'Sem permissão para lançar para este profissional';
  end if;
  select * into svc from public.services where id = p_service and salon_id = prof.salon_id;
  if not found then raise exception 'Serviço não encontrado'; end if;
  select * into ps from public.professional_services where professional_id = prof.id and service_id = svc.id;

  select timezone into v_tz from public.salons where id = prof.salon_id;
  v_today := (now() at time zone v_tz)::date;
  if p_day is null or p_day > v_today then
    raise exception 'O encaixe é lançado no dia do atendimento (hoje ou um dia que já passou).';
  end if;
  v_start := case when p_day = v_today then date_trunc('minute', now())
                  else (p_day + time '12:00') at time zone v_tz end;

  v_price := coalesce(ps.price_cents, svc.price_cents);
  -- valor combinado diferente: só quem vê os valores do salão pode mudar
  if p_price_cents is not null and p_price_cents >= 0
     and coalesce(public.has_permission(prof.salon_id, 'faturamento'), false) then
    v_price := p_price_cents;
  end if;

  if v_phone !~ '^55' then v_phone := '55' || v_phone; end if;
  if v_phone !~ '^55[0-9]{10,11}$' then raise exception 'Telefone inválido. Use DDD + número.'; end if;

  insert into public.clients (salon_id, phone, name)
  values (prof.salon_id, v_phone, nullif(trim(p_name), ''))
  on conflict (salon_id, phone) do update
     set name = coalesce(public.clients.name, excluded.name)
  returning * into v_client;

  insert into public.appointments
    (salon_id, professional_id, client_id, service_id, starts_at, ends_at, price_cents,
     source, notes, status, walk_in)
  values
    (prof.salon_id, prof.id, v_client.id, svc.id, v_start,
     v_start + make_interval(mins => coalesce(ps.duration_min, svc.duration_min)),
     v_price, 'salon', nullif(trim(p_notes), ''), 'completed', true)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.log_walk_in(uuid, uuid, date, text, text, int, text) from public, anon;
grant execute on function public.log_walk_in(uuid, uuid, date, text, text, int, text) to authenticated;

-- Apaga um encaixe lançado errado (some do dia, do faturamento e da comissão).
create or replace function public.remove_walk_in(p_appointment uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  a public.appointments;
begin
  select * into a from public.appointments where id = p_appointment;
  if not found or not a.walk_in then raise exception 'Encaixe não encontrado'; end if;
  if not coalesce(public.is_salon_owner(a.salon_id)
                  or public.my_professional_id(a.salon_id) = a.professional_id
                  or public.has_permission(a.salon_id, 'agenda_equipe'), false) then
    raise exception 'Sem permissão para apagar este encaixe';
  end if;
  delete from public.appointments where id = a.id;
end $$;
revoke execute on function public.remove_walk_in(uuid) from public, anon;
grant execute on function public.remove_walk_in(uuid) to authenticated;
