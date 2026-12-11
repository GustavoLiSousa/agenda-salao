-- =====================================================================
-- Acrescentar serviço num atendimento já marcado.
-- Ex.: cliente marcou só Corte e na hora pediu Barba também.
-- O serviço extra vira uma linha própria em appointments (conta no
-- faturamento, nos relatórios e na comissão, com a regra do serviço),
-- ligada ao atendimento original por extra_of.
--   * "dentro do mesmo horário" (extra_inside = true): ocupa o mesmo
--     período do original e NÃO conta como choque de horário.
--   * "estender o horário": começa quando o atendimento termina e ocupa
--     a agenda normalmente (se encostar no próximo cliente, é recusado).
-- O extra segue o original: atendido/faltou/desmarcado/desfazer e, se o
-- original for remarcado, o extra vai junto.
-- Quem pode: dono sempre; profissional só com a permissão
-- "acrescentar_servico" (o dono liga em Equipe).
-- Tudo fica registrado no Histórico (auditoria) do salão.
-- =====================================================================

alter table public.appointments
  add column if not exists extra_of uuid references public.appointments(id) on delete cascade,
  add column if not exists extra_inside boolean not null default false;
create index if not exists appointments_extra_of_idx on public.appointments (extra_of) where extra_of is not null;

-- choque de horário: o serviço feito dentro do mesmo horário não conta
alter table public.appointments drop constraint if exists no_overlap;
alter table public.appointments add constraint no_overlap exclude using gist (
  professional_id with =,
  tstzrange(starts_at, ends_at) with &&
) where (status = 'confirmed' and not extra_inside);

-- Acrescenta um serviço. p_inside = true: dentro do mesmo horário.
create or replace function public.add_service_to_appointment(
  p_appointment uuid,
  p_service uuid,
  p_inside boolean,
  p_price_cents int default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a public.appointments;
  svc public.services;
  ps public.professional_services;
  v_price int;
  v_min int;
  v_start timestamptz;
  v_end timestamptz;
  v_id uuid;
begin
  select * into a from public.appointments where id = p_appointment;
  if not found then raise exception 'Agendamento não encontrado'; end if;
  if a.extra_of is not null then
    select * into a from public.appointments where id = a.extra_of;
  end if;
  if a.status = 'cancelled' then raise exception 'Este horário foi desmarcado.'; end if;
  if not coalesce(public.has_permission(a.salon_id, 'acrescentar_servico'), false) then
    raise exception 'Você não tem permissão para acrescentar serviço. Peça ao dono do salão.';
  end if;
  if not coalesce(public.is_salon_owner(a.salon_id)
                  or public.my_professional_id(a.salon_id) = a.professional_id
                  or public.has_permission(a.salon_id, 'agenda_equipe'), false) then
    raise exception 'Você só pode mexer na sua própria agenda.';
  end if;

  select * into svc from public.services where id = p_service and salon_id = a.salon_id;
  if not found then raise exception 'Serviço não encontrado'; end if;
  select * into ps from public.professional_services where professional_id = a.professional_id and service_id = svc.id;
  v_min := coalesce(ps.duration_min, svc.duration_min);
  v_price := coalesce(ps.price_cents, svc.price_cents);
  -- valor diferente da tabela: só quem vê os valores do salão pode mudar
  if p_price_cents is not null and p_price_cents >= 0
     and coalesce(public.has_permission(a.salon_id, 'faturamento'), false) then
    v_price := p_price_cents;
  end if;

  if coalesce(p_inside, true) then
    v_start := a.starts_at;
    v_end := a.ends_at;
  else
    -- emenda no fim do atendimento (ou do último serviço já estendido)
    select max(x.ends_at) into v_start from public.appointments x
     where (x.id = a.id or (x.extra_of = a.id and not x.extra_inside));
    v_end := v_start + make_interval(mins => v_min);
  end if;

  begin
    insert into public.appointments
      (salon_id, professional_id, client_id, service_id, starts_at, ends_at, price_cents,
       source, status, extra_of, extra_inside, walk_in)
    values
      (a.salon_id, a.professional_id, a.client_id, svc.id, v_start, v_end, v_price,
       'salon', a.status, a.id, coalesce(p_inside, true), a.walk_in)
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'Estendendo, o horário encosta no próximo cliente. Escolha "dentro do mesmo horário" ou mude o próximo horário.'
      using errcode = '23P01';
  end;

  -- o cliente não recebe lembrete/pesquisa duplicados (se as automações existirem)
  begin
    update public.appointments
       set reminder_24h_at = now(), reminder_2h_at = now(), nps_sent_at = now(), client_confirmed_at = a.client_confirmed_at
     where id = v_id;
  exception when undefined_column then null;
  end;
  -- não dispara aviso de "novo agendamento" para o profissional
  begin
    delete from public.notifications where appointment_id = v_id;
  exception when undefined_table or undefined_column then null;
  end;
  return v_id;
end $$;
revoke execute on function public.add_service_to_appointment(uuid, uuid, boolean, int) from public, anon;
grant execute on function public.add_service_to_appointment(uuid, uuid, boolean, int) to authenticated;

-- Tira um serviço acrescentado por engano.
create or replace function public.remove_added_service(p_appointment uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  a public.appointments;
begin
  select * into a from public.appointments where id = p_appointment;
  if not found or a.extra_of is null then raise exception 'Serviço acrescentado não encontrado'; end if;
  if not coalesce(public.has_permission(a.salon_id, 'acrescentar_servico'), false) then
    raise exception 'Você não tem permissão para mexer nos serviços acrescentados.';
  end if;
  if not coalesce(public.is_salon_owner(a.salon_id)
                  or public.my_professional_id(a.salon_id) = a.professional_id
                  or public.has_permission(a.salon_id, 'agenda_equipe'), false) then
    raise exception 'Você só pode mexer na sua própria agenda.';
  end if;
  delete from public.appointments where id = a.id;
end $$;
revoke execute on function public.remove_added_service(uuid) from public, anon;
grant execute on function public.remove_added_service(uuid) to authenticated;

-- O serviço acrescentado acompanha o atendimento original.
create or replace function private.appointment_extras_follow()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.extra_of is not null then return null; end if;
  if new.status is distinct from old.status then
    update public.appointments
       set status = new.status, cancelled_at = new.cancelled_at, cancel_reason = new.cancel_reason
     where extra_of = new.id and status is distinct from new.status;
  end if;
  if new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
     or new.professional_id is distinct from old.professional_id then
    update public.appointments
       set starts_at = new.starts_at, ends_at = new.ends_at, professional_id = new.professional_id
     where extra_of = new.id and extra_inside;
    update public.appointments
       set starts_at = starts_at + (new.ends_at - old.ends_at),
           ends_at = ends_at + (new.ends_at - old.ends_at),
           professional_id = new.professional_id
     where extra_of = new.id and not extra_inside;
  end if;
  return null;
end $$;
revoke execute on function private.appointment_extras_follow() from public, anon, authenticated;

drop trigger if exists appointments_extras_follow on public.appointments;
create trigger appointments_extras_follow
  after update of status, starts_at, ends_at, professional_id on public.appointments
  for each row execute function private.appointment_extras_follow();

-- Conferir (deve mostrar as 2 colunas novas):
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'appointments' and column_name in ('extra_of', 'extra_inside');
