-- Bloqueio manual do salão, em dois níveis, ligado e desligado só pelo administrador:
--   liberado  : tudo funciona (é assim que todos os salões começam e continuam)
--   restrito  : o link não aceita agendamento novo; dono e equipe só consultam a agenda
--   bloqueado : igual ao restrito, e dono e equipe só veem a tela de acesso suspenso
-- Nada é apagado. Horários já marcados continuam valendo: o cliente pode confirmar,
-- desmarcar, remarcar e avaliar, e os lembretes continuam saindo.
-- Nada muda sozinho por vencimento. Pode rodar mais de uma vez.
-- Rode depois do whatsapp_do_adm.sql.

alter table public.salon_licenses
  add column if not exists access_level text not null default 'liberado',
  add column if not exists access_changed_at timestamptz;
alter table public.salon_licenses drop constraint if exists salon_licenses_access_level_check;
alter table public.salon_licenses add constraint salon_licenses_access_level_check
  check (access_level in ('liberado', 'restrito', 'bloqueado'));

-- Nível do salão, para uso interno
create or replace function private.salon_level(p_salon uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select access_level from public.salon_licenses where salon_id = p_salon), 'liberado');
$$;
revoke all on function private.salon_level(uuid) from public;

-- Para o painel: nível e WhatsApp do administrador. Só responde a quem é do salão.
create or replace function public.salon_access(p_salon uuid)
returns table (level text, contact text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (coalesce(public.is_salon_member(p_salon), false) or coalesce(public.is_platform_admin(), false)) then
    return;
  end if;
  level := private.salon_level(p_salon);
  if level <> 'liberado' and to_regclass('public.platform_settings') is not null then
    select s.whatsapp into contact from public.platform_settings s where s.id;
  end if;
  return next;
end $$;
revoke all on function public.salon_access(uuid) from public, anon;
grant execute on function public.salon_access(uuid) to authenticated;

-- Para o link do cliente: só diz se aceita agendamento novo, sem dizer o motivo
create or replace function public.salon_booking_open(p_salon uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select private.salon_level(p_salon) = 'liberado';
$$;
revoke all on function public.salon_booking_open(uuid) from public;
grant execute on function public.salon_booking_open(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Trava no banco
-- ---------------------------------------------------------------------
create or replace function private.salon_access_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := case when tg_op = 'INSERT' then to_jsonb(new) else to_jsonb(old) end;
  v_claims text := nullif(current_setting('request.jwt.claims', true), '');
  v_salon uuid;
begin
  -- rotinas do próprio banco (relógio, SQL Editor) e chave de serviço passam
  if v_claims is null or (v_claims::jsonb ->> 'role') = 'service_role' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_table_name = 'salons' then v_salon := (r->>'id')::uuid;
  elsif r ? 'salon_id' then v_salon := (r->>'salon_id')::uuid;
  elsif r ? 'professional_id' then select salon_id into v_salon from public.professionals where id = (r->>'professional_id')::uuid;
  elsif r ? 'client_package_id' then select salon_id into v_salon from public.client_packages where id = (r->>'client_package_id')::uuid;
  elsif r ? 'package_id' then select salon_id into v_salon from public.packages where id = (r->>'package_id')::uuid;
  end if;

  if v_salon is null or private.salon_level(v_salon) = 'liberado' or coalesce(public.is_platform_admin(), false) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  -- cliente remarcando: o horário antigo foi trocado nesta mesma operação
  if tg_table_name = 'appointments' and tg_op = 'INSERT' and exists (
    select 1 from public.appointments a
     where a.salon_id = v_salon and a.client_id = (n->>'client_id')::uuid
       and a.status = 'cancelled' and a.cancelled_at = now() and a.cancel_reason = 'Remarcado pelo cliente'
  ) then
    return new;
  end if;

  -- a pessoa atualizando o próprio cadastro de cliente
  if tg_table_name = 'clients' and tg_op = 'UPDATE' and auth.uid() is not null
     and (n->>'user_id')::uuid = auth.uid() then
    return new;
  end if;

  if coalesce(public.is_salon_member(v_salon), false) then
    raise exception 'O acesso do salão está restrito. Fale com o suporte da Agenda Inteligente.';
  end if;

  -- cliente ou visitante: só não entra agendamento novo nem lista de espera
  if tg_op = 'INSERT' and tg_table_name in ('appointments', 'waitlist_entries') then
    raise exception 'Agendamento online indisponível no momento.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function private.salon_access_guard() from public;

do $$
declare
  t text;
begin
  foreach t in array array[
    'public.professionals', 'public.salon_members', 'public.services', 'public.professional_services',
    'public.working_hours', 'public.working_day_overrides', 'public.time_blocks', 'public.clients',
    'public.appointments', 'public.appointment_payments', 'public.payment_skips', 'public.reviews',
    'public.packages', 'public.package_items', 'public.client_packages', 'public.client_package_items',
    'public.package_uses', 'public.package_requests', 'public.salon_join_requests', 'public.waitlist_entries',
    'public.deposit_rules', 'public.professional_commissions', 'public.service_commissions',
    'public.house_service_commissions', 'public.salon_commission_settings', 'public.commission_payouts',
    'public.commission_adjustments', 'public.products', 'public.stock_movements',
    'private.salon_whatsapp', 'private.salon_whatsapp_agent'
  ] loop
    if to_regclass(t) is not null then
      execute format('drop trigger if exists a0_salon_access on %s', t);
      execute format('create trigger a0_salon_access before insert or update or delete on %s for each row execute function private.salon_access_guard()', t);
    end if;
  end loop;
  drop trigger if exists a0_salon_access on public.salons;
  create trigger a0_salon_access before update or delete on public.salons
    for each row execute function private.salon_access_guard();
end $$;

-- Mensagens que chamam o cliente para marcar não saem com o link fechado (lembretes saem)
create or replace function private.salon_access_outbox() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('vaga', 'retorno', 'carrinho') and private.salon_level(new.salon_id) <> 'liberado' then
    return null;
  end if;
  return new;
end $$;
revoke all on function private.salon_access_outbox() from public;
do $$
begin
  if to_regclass('public.message_outbox') is not null then
    drop trigger if exists a0_salon_access on public.message_outbox;
    create trigger a0_salon_access before insert on public.message_outbox
      for each row execute function private.salon_access_outbox();
  end if;
end $$;
