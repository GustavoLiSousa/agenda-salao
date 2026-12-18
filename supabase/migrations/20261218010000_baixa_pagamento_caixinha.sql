-- =====================================================================
-- Baixa do pagamento e caixinha no "Atendido"
--
-- Ao tocar em Atendido na Agenda abre uma janelinha para dar baixa:
--   * valor dos serviços (com os acrescentados), travado; desconto à
--     parte, em R$ ou %, com motivo. A comissão passa a ser calculada
--     sobre o valor COM desconto (o desconto é repartido entre os
--     serviços do atendimento, em appointments.discount_cents);
--   * forma de pagamento (dinheiro, pix, débito, crédito), podendo
--     dividir em duas;
--   * caixinha opcional (valor e forma): 100% do profissional, fora do
--     faturamento do salão e da comissão;
--   * "Não cobrar" (sessão de pacote, cortesia);
--   * Pular: marca atendido e deixa a baixa para depois.
--
-- Atendimento que já terminou e está sem baixa:
--   * aparece com o selo "Sem baixa" e conta no menu;
--   * 30 min depois do fim o profissional recebe UM aviso (agrupado);
--   * no fim do expediente, um resumo para ele e cópia para o dono.
-- Só conta a partir de quando este SQL rodar (salons.baixa_desde), para
-- não acusar os atendimentos antigos.
--
-- Quem pode:
--   * dar baixa: o dono, o profissional no próprio atendimento e quem
--     tem a permissão "agenda da equipe" (recepção) em todos;
--   * corrigir/desfazer no mesmo dia: quem deu a baixa ou o profissional
--     do atendimento;
--   * corrigir/desfazer de outro dia ou de outro profissional: o dono ou
--     quem tem a permissão nova "corrigir_pagamentos" (vem desligada).
-- Tudo vai para o Histórico (auditoria): deu baixa, corrigiu (antes e
-- depois), desfez e pulou.
--
-- Só cria coisas novas; pode rodar mais de uma vez.
-- =====================================================================

-- A partir de quando o salão controla baixas (os antigos não contam)
alter table public.salons add column if not exists baixa_desde timestamptz not null default now();

-- Parte do desconto da baixa que cabe a cada serviço do atendimento.
-- A comissão é calculada sobre (valor − desconto).
alter table public.appointments add column if not exists discount_cents int not null default 0;

-- A auditoria do horário ignora a comissão congelada e a parte do desconto
-- (o desconto já aparece no registro da baixa).
drop trigger if exists audit_appointments_update on public.appointments;
create trigger audit_appointments_update after update on public.appointments
  for each row
  when ((to_jsonb(old) - array['commission_cents', 'commission_rule', 'commission_frozen_at', 'discount_cents'])
        is distinct from (to_jsonb(new) - array['commission_cents', 'commission_rule', 'commission_frozen_at', 'discount_cents']))
  execute function public.audit_row();

-- Mudou o desconto: a comissão é calculada de novo (igual a mudar o valor)
create or replace function public.appointment_commission_unfreeze() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.commission_frozen_at is not null and (
       new.price_cents is distinct from old.price_cents
    or new.discount_cents is distinct from old.discount_cents
    or new.service_id is distinct from old.service_id
    or new.professional_id is distinct from old.professional_id
    or new.courtesy is distinct from old.courtesy
    or new.status in ('cancelled', 'no_show')
  ) then
    new.commission_cents := null;
    new.commission_rule := null;
    new.commission_frozen_at := null;
  end if;
  return new;
end $$;
revoke execute on function public.appointment_commission_unfreeze() from public, anon, authenticated;

-- Congelamento da comissão: igual ao das comissões v2, mas sobre o valor com desconto
create or replace function public.freeze_commissions(p_salon uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  s public.salon_commission_settings;
  n integer := 0;
  m integer;
begin
  if auth.uid() is not null and not public.is_salon_member(p_salon) then
    raise exception 'Sem acesso a este salão.';
  end if;
  select * into s from public.salon_commission_settings where salon_id = p_salon;

  -- Cortesia/permuta: valor definido pelo dono (padrão R$ 0,00)
  update public.appointments a
     set commission_cents = coalesce(s.courtesy_cents, 0),
         commission_rule = jsonb_build_object('mode', 'fixed', 'fixed_cents', coalesce(s.courtesy_cents, 0), 'source', 'courtesy'),
         commission_frozen_at = now()
   where a.salon_id = p_salon
     and a.commission_frozen_at is null
     and a.courtesy
     and (a.status = 'completed' or (a.status = 'confirmed' and a.ends_at < now()));
  get diagnostics m = row_count; n := n + m;

  -- Atendimentos comuns
  with todo as (
    select a.id, r.rule, greatest(0, a.price_cents - coalesce(a.discount_cents, 0)) as price_cents
      from public.appointments a
      cross join lateral (select public._commission_rule(a.professional_id, a.service_id, a.salon_id) as rule) r
     where a.salon_id = p_salon
       and a.commission_frozen_at is null
       and not a.courtesy
       and (a.status = 'completed' or (a.status = 'confirmed' and a.ends_at < now()))
       and r.rule is not null
  )
  update public.appointments a
     set commission_cents = public._commission_apply(t.rule, t.price_cents),
         commission_rule = t.rule,
         commission_frozen_at = now()
    from todo t
   where a.id = t.id;
  get diagnostics m = row_count; n := n + m;

  -- Vendas de produto: % do profissional (ou da casa) sobre a venda ou sobre o lucro
  with todo as (
    select v.id,
           coalesce(pc.product_pct, s.product_pct) as pct,
           coalesce(s.product_base, 'price') as base,
           abs(v.quantity) * case
             when coalesce(s.product_base, 'price') = 'margin'
               then greatest(0, coalesce(v.unit_price_cents, 0) - coalesce(v.unit_cost_cents, pr.cost_cents, 0))
             else coalesce(v.unit_price_cents, 0)
           end as base_cents
      from public.stock_movements v
      left join public.professional_commissions pc on pc.professional_id = v.professional_id
      left join public.products pr on pr.id = v.product_id
     where v.salon_id = p_salon
       and v.kind = 'venda'
       and v.professional_id is not null
       and v.commission_cents is null
  )
  update public.stock_movements v
     set commission_cents = round(t.base_cents * t.pct / 100)::int,
         commission_rule = jsonb_build_object('mode', 'pct', 'pct', t.pct, 'base', t.base)
    from todo t
   where v.id = t.id and t.pct is not null;
  get diagnostics m = row_count; n := n + m;

  return n;
end $$;
revoke execute on function public.freeze_commissions(uuid) from public, anon;
grant execute on function public.freeze_commissions(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Baixas
-- ---------------------------------------------------------------------
create table if not exists public.appointment_payments (
  id              uuid primary key default gen_random_uuid(),
  appointment_id  uuid not null unique references public.appointments(id) on delete cascade,
  salon_id        uuid not null references public.salons(id) on delete cascade,
  professional_id uuid references public.professionals(id) on delete set null,
  client_id       uuid references public.clients(id) on delete set null,
  -- dia do atendimento no fuso do salão (para os relatórios)
  day             date not null,
  services_cents  int not null default 0 check (services_cents >= 0),
  discount_cents  int not null default 0 check (discount_cents >= 0),
  -- desconto dado em %: guarda a % para mostrar (o valor vale em discount_cents)
  discount_pct    numeric(5,2) check (discount_pct is null or (discount_pct > 0 and discount_pct <= 100)),
  discount_reason text check (discount_reason is null or length(discount_reason) <= 120),
  total_cents     int not null default 0 check (total_cents >= 0),
  method1         text check (method1 in ('dinheiro', 'pix', 'debito', 'credito')),
  amount1_cents   int not null default 0 check (amount1_cents >= 0),
  method2         text check (method2 in ('dinheiro', 'pix', 'debito', 'credito')),
  amount2_cents   int not null default 0 check (amount2_cents >= 0),
  tip_cents       int not null default 0 check (tip_cents >= 0),
  tip_method      text check (tip_method in ('dinheiro', 'pix', 'debito', 'credito')),
  -- não cobrado: 'pacote' (sessão já paga), 'cortesia' ou 'outro'
  free_reason     text check (free_reason in ('pacote', 'cortesia', 'outro')),
  note            text check (note is null or length(note) <= 300),
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint appointment_payments_split check (amount1_cents + amount2_cents = total_cents),
  constraint appointment_payments_method check (total_cents = 0 or method1 is not null),
  constraint appointment_payments_method2 check (amount2_cents = 0 or method2 is not null),
  constraint appointment_payments_tip check (tip_cents = 0 or tip_method is not null)
);
create index if not exists appointment_payments_salon_day on public.appointment_payments (salon_id, day);
create index if not exists appointment_payments_pro_day on public.appointment_payments (professional_id, day);

alter table public.appointment_payments enable row level security;
-- dono e quem vê valores veem todas; o profissional vê as dele
drop policy if exists "equipe ve as baixas" on public.appointment_payments;
create policy "equipe ve as baixas" on public.appointment_payments for select to authenticated
  using (
    coalesce(public.has_permission(salon_id, 'faturamento'), false)
    or (professional_id is not null and professional_id = public.my_professional_id(salon_id))
  );

-- "Pulou a baixa" (fica registrado no Histórico; a baixa continua pendente)
create table if not exists public.payment_skips (
  id              uuid primary key default gen_random_uuid(),
  appointment_id  uuid not null references public.appointments(id) on delete cascade,
  salon_id        uuid not null references public.salons(id) on delete cascade,
  professional_id uuid references public.professionals(id) on delete set null,
  client_id       uuid references public.clients(id) on delete set null,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now()
);
create index if not exists payment_skips_appt on public.payment_skips (appointment_id);
alter table public.payment_skips enable row level security;

-- Histórico (auditoria)
drop trigger if exists audit_appointment_payments on public.appointment_payments;
create trigger audit_appointment_payments after insert or update or delete on public.appointment_payments
  for each row execute function public.audit_row();
drop trigger if exists audit_payment_skips on public.payment_skips;
create trigger audit_payment_skips after insert on public.payment_skips
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- Regras de quem pode
-- ---------------------------------------------------------------------
-- Pode dar baixa neste atendimento?
create or replace function private.can_close_appointment(a public.appointments)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.is_salon_owner(a.salon_id)
                  or public.my_professional_id(a.salon_id) = a.professional_id
                  or public.has_permission(a.salon_id, 'agenda_equipe'), false);
$$;

-- Pode corrigir/desfazer esta baixa?
create or replace function private.can_fix_payment(p public.appointment_payments)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text;
begin
  if coalesce(public.has_permission(p.salon_id, 'corrigir_pagamentos'), false) then return true; end if;
  select coalesce(timezone, 'America/Sao_Paulo') into v_tz from public.salons where id = p.salon_id;
  -- no mesmo dia: quem deu a baixa ou o profissional do atendimento
  return coalesce(
    (p.created_at at time zone v_tz)::date = (now() at time zone v_tz)::date
    and (p.created_by = auth.uid()
         or (p.professional_id is not null and p.professional_id = public.my_professional_id(p.salon_id))),
    false);
end $$;
revoke all on function private.can_close_appointment(public.appointments) from public;
revoke all on function private.can_fix_payment(public.appointment_payments) from public;

-- Para a tela: o que esta pessoa pode fazer com a baixa deste atendimento
create or replace function public.payment_access(p_appointment uuid)
returns table (can_close boolean, can_fix boolean, payout_done boolean)
language plpgsql stable security definer set search_path = public, private as $$
declare
  a public.appointments;
  p public.appointment_payments;
begin
  select * into a from public.appointments where id = p_appointment;
  if not found then return; end if;
  if a.extra_of is not null then select * into a from public.appointments where id = a.extra_of; end if;
  if not public.is_salon_member(a.salon_id) then return; end if;
  select * into p from public.appointment_payments where appointment_id = a.id;
  return query select
    private.can_close_appointment(a),
    case when p.id is null then private.can_close_appointment(a) else private.can_fix_payment(p) end,
    exists (select 1 from public.commission_payouts cp
             where cp.salon_id = a.salon_id and cp.professional_id = a.professional_id
               and coalesce(p.day, (a.starts_at at time zone coalesce((select timezone from public.salons where id = a.salon_id), 'America/Sao_Paulo'))::date)
                   between cp.period_from and cp.period_to);
end $$;
revoke execute on function public.payment_access(uuid) from public, anon;
grant execute on function public.payment_access(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Dar baixa (ou corrigir)
-- ---------------------------------------------------------------------
create or replace function public.register_payment(
  p_appointment   uuid,
  p_discount_cents int default 0,
  p_discount_pct  numeric default null,
  p_discount_reason text default null,
  p_method1       text default null,
  p_method2       text default null,
  p_amount2_cents int default 0,
  p_tip_cents     int default 0,
  p_tip_method    text default null,
  p_free_reason   text default null,
  p_note          text default null
) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  a public.appointments;
  v_old public.appointment_payments;
  v_tz text;
  v_services int;
  v_discount int := 0;
  v_pct numeric;
  v_reason text;
  v_left int;
  v_share int;
  it record;
  v_total int;
  v_m1 text;
  v_m2 text;
  v_a1 int := 0;
  v_a2 int := 0;
  v_tip int := greatest(0, coalesce(p_tip_cents, 0));
  v_tm text;
  v_free text := nullif(p_free_reason, '');
  v_id uuid;
  methods text[] := array['dinheiro', 'pix', 'debito', 'credito'];
begin
  select * into a from public.appointments where id = p_appointment;
  if not found then raise exception 'Atendimento não encontrado.'; end if;
  if a.extra_of is not null then select * into a from public.appointments where id = a.extra_of; end if;
  if a.status in ('cancelled', 'no_show') then
    raise exception 'Este horário está como desmarcado ou falta. Desfaça antes de dar baixa.';
  end if;
  if not private.can_close_appointment(a) then
    raise exception 'Você só pode dar baixa nos seus atendimentos.';
  end if;
  select * into v_old from public.appointment_payments where appointment_id = a.id;
  if v_old.id is not null and not private.can_fix_payment(v_old) then
    raise exception 'Esta baixa é de outro dia ou de outra pessoa. Para corrigir, peça ao dono do salão (ou a quem pode corrigir pagamentos).';
  end if;

  select coalesce(timezone, 'America/Sao_Paulo') into v_tz from public.salons where id = a.salon_id;
  v_services := a.price_cents + coalesce((
    select sum(x.price_cents) from public.appointments x where x.extra_of = a.id and x.status <> 'cancelled'
  ), 0);

  if v_free is not null then
    if v_free not in ('pacote', 'cortesia', 'outro') then raise exception 'Motivo inválido.'; end if;
    v_total := 0;
  else
    v_discount := greatest(0, coalesce(p_discount_cents, 0));
    if v_discount > v_services then raise exception 'O desconto é maior que o valor dos serviços.'; end if;
    if v_discount > 0 then
      v_pct := case when p_discount_pct > 0 and p_discount_pct <= 100 then round(p_discount_pct, 2) end;
      v_reason := nullif(left(trim(coalesce(p_discount_reason, '')), 120), '');
    end if;
    v_total := v_services - v_discount;
    v_m1 := nullif(p_method1, '');
    v_m2 := nullif(p_method2, '');
    if v_m1 is not null and not v_m1 = any(methods) then raise exception 'Forma de pagamento inválida.'; end if;
    if v_m2 is not null and not v_m2 = any(methods) then raise exception 'Forma de pagamento inválida.'; end if;
    if v_total > 0 and v_m1 is null then raise exception 'Escolha a forma de pagamento.'; end if;
    if v_total = 0 then
      v_m1 := null; v_m2 := null;
    elsif v_m2 is null or v_m2 = v_m1 then
      v_m2 := null; v_a1 := v_total;
    else
      v_a2 := coalesce(p_amount2_cents, 0);
      if v_a2 <= 0 or v_a2 >= v_total then
        raise exception 'Confira quanto foi na segunda forma de pagamento (precisa ser menor que o total).';
      end if;
      v_a1 := v_total - v_a2;
    end if;
  end if;

  if v_tip > 0 then
    v_tm := nullif(p_tip_method, '');
    if v_tm is null or not v_tm = any(methods) then raise exception 'Escolha como veio a caixinha.'; end if;
  end if;

  -- atendido (os serviços acrescentados acompanham)
  if a.status = 'confirmed' then
    update public.appointments set status = 'completed' where id = a.id;
  end if;

  insert into public.appointment_payments as p
    (appointment_id, salon_id, professional_id, client_id, day, services_cents, discount_cents, total_cents,
     method1, amount1_cents, method2, amount2_cents, tip_cents, tip_method, free_reason, note, discount_pct, discount_reason)
  values
    (a.id, a.salon_id, a.professional_id, a.client_id, (a.starts_at at time zone v_tz)::date, v_services, v_discount, v_total,
     v_m1, v_a1, v_m2, v_a2, v_tip, v_tm, v_free, nullif(left(trim(coalesce(p_note, '')), 300), ''), v_pct, v_reason)
  on conflict (appointment_id) do update set
    professional_id = excluded.professional_id,
    services_cents = excluded.services_cents,
    discount_cents = excluded.discount_cents,
    discount_pct = excluded.discount_pct,
    discount_reason = excluded.discount_reason,
    total_cents = excluded.total_cents,
    method1 = excluded.method1,
    amount1_cents = excluded.amount1_cents,
    method2 = excluded.method2,
    amount2_cents = excluded.amount2_cents,
    tip_cents = excluded.tip_cents,
    tip_method = excluded.tip_method,
    free_reason = excluded.free_reason,
    note = excluded.note,
    updated_at = now()
  -- nada mudou: não grava (nem cria registro vazio no Histórico)
  where (p.professional_id, p.services_cents, p.discount_cents, p.discount_pct, p.discount_reason, p.total_cents,
         p.method1, p.amount1_cents, p.method2, p.amount2_cents, p.tip_cents, p.tip_method, p.free_reason, p.note)
        is distinct from
        (excluded.professional_id, excluded.services_cents, excluded.discount_cents, excluded.discount_pct,
         excluded.discount_reason, excluded.total_cents, excluded.method1, excluded.amount1_cents, excluded.method2,
         excluded.amount2_cents, excluded.tip_cents, excluded.tip_method, excluded.free_reason, excluded.note)
  returning p.id into v_id;
  v_id := coalesce(v_id, v_old.id);

  -- reparte o desconto entre os serviços do atendimento (proporcional ao valor),
  -- para a comissão de cada um sair sobre o valor com desconto
  v_left := v_discount;
  for it in
    select y.id, y.price_cents, row_number() over (order by y.price_cents desc, y.id) as rn, count(*) over () as n
      from public.appointments y
     where (y.id = a.id or (y.extra_of = a.id and y.status <> 'cancelled'))
  loop
    v_share := case when it.rn = it.n then v_left
                    when v_services = 0 then 0
                    else least(v_left, round(v_discount::numeric * it.price_cents / v_services)::int) end;
    v_left := v_left - v_share;
    update public.appointments set discount_cents = v_share where id = it.id and discount_cents is distinct from v_share;
  end loop;
  return v_id;
end $$;
revoke execute on function public.register_payment(uuid, int, numeric, text, text, text, int, int, text, text, text) from public, anon;
grant execute on function public.register_payment(uuid, int, numeric, text, text, text, int, int, text, text, text) to authenticated;

-- Desfazer a baixa (o atendimento continua atendido, volta a ficar "sem baixa")
create or replace function public.remove_payment(p_appointment uuid)
returns void
language plpgsql security definer set search_path = public, private as $$
declare
  p public.appointment_payments;
begin
  select * into p from public.appointment_payments where appointment_id = p_appointment;
  if not found then return; end if;
  if not private.can_fix_payment(p) then
    raise exception 'Esta baixa é de outro dia ou de outra pessoa. Para desfazer, peça ao dono do salão (ou a quem pode corrigir pagamentos).';
  end if;
  delete from public.appointment_payments where id = p.id;
  update public.appointments set discount_cents = 0
   where (id = p.appointment_id or extra_of = p.appointment_id) and discount_cents <> 0;
end $$;
revoke execute on function public.remove_payment(uuid) from public, anon;
grant execute on function public.remove_payment(uuid) to authenticated;

-- Pular: marca atendido e deixa a baixa para depois (registra no Histórico)
create or replace function public.skip_payment(p_appointment uuid)
returns void
language plpgsql security definer set search_path = public, private as $$
declare
  a public.appointments;
begin
  select * into a from public.appointments where id = p_appointment;
  if not found then raise exception 'Atendimento não encontrado.'; end if;
  if a.extra_of is not null then select * into a from public.appointments where id = a.extra_of; end if;
  if not private.can_close_appointment(a) then raise exception 'Você só pode mexer nos seus atendimentos.'; end if;
  if a.status in ('cancelled', 'no_show') then raise exception 'Este horário está como desmarcado ou falta.'; end if;
  if a.status = 'confirmed' then
    update public.appointments set status = 'completed' where id = a.id;
  end if;
  if not exists (select 1 from public.appointment_payments where appointment_id = a.id) then
    insert into public.payment_skips (appointment_id, salon_id, professional_id, client_id)
    values (a.id, a.salon_id, a.professional_id, a.client_id);
  end if;
end $$;
revoke execute on function public.skip_payment(uuid) from public, anon;
grant execute on function public.skip_payment(uuid) to authenticated;

-- Voltou de "atendido" (desfazer, faltou, desmarcou): a baixa sai junto
create or replace function private.appointment_payment_follow()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.extra_of is null and old.status = 'completed' and new.status <> 'completed' then
    delete from public.appointment_payments where appointment_id = new.id;
    update public.appointments set discount_cents = 0
     where (id = new.id or extra_of = new.id) and discount_cents <> 0;
  end if;
  return null;
end $$;
revoke all on function private.appointment_payment_follow() from public, anon, authenticated;
drop trigger if exists appointments_payment_follow on public.appointments;
create trigger appointments_payment_follow
  after update of status on public.appointments
  for each row execute function private.appointment_payment_follow();

-- ---------------------------------------------------------------------
-- Atendimentos sem baixa (já terminaram e ninguém deu baixa)
-- p_only_mine = true: só os do próprio profissional
-- ---------------------------------------------------------------------
create or replace function public.sem_baixa(p_salon uuid, p_only_mine boolean default false)
returns table (
  id uuid, professional_id uuid, professional_name text, starts_at timestamptz, ends_at timestamptz,
  status text, client_name text, for_name text, service_name text, price_cents int, walk_in boolean
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := public.my_professional_id(p_salon);
  v_all boolean := coalesce(public.is_salon_owner(p_salon) or public.has_permission(p_salon, 'agenda_equipe'), false);
begin
  if not public.is_salon_member(p_salon) then return; end if;
  if (p_only_mine or not v_all) and v_me is null then return; end if;
  return query
    select a.id, a.professional_id, pr.name, a.starts_at, a.ends_at, a.status::text,
           coalesce(nullif(trim(c.name), ''), c.phone, 'Cliente'), a.for_name,
           coalesce(sv.name, 'Serviço') || coalesce(' + ' || ex.names, ''),
           a.price_cents + coalesce(ex.cents, 0)::int, a.walk_in
      from public.appointments a
      join public.salons sl on sl.id = a.salon_id
      left join public.professionals pr on pr.id = a.professional_id
      left join public.clients c on c.id = a.client_id
      left join public.services sv on sv.id = a.service_id
      left join lateral (
        select string_agg(s2.name, ' + ' order by e.starts_at) as names, sum(e.price_cents) as cents
          from public.appointments e left join public.services s2 on s2.id = e.service_id
         where e.extra_of = a.id and e.status <> 'cancelled'
      ) ex on true
     where a.salon_id = p_salon
       and a.extra_of is null
       and a.status in ('confirmed', 'completed')
       and a.ends_at <= now()
       and a.starts_at >= sl.baixa_desde
       and not exists (select 1 from public.appointment_payments x where x.appointment_id = a.id)
       and ((v_all and not p_only_mine) or a.professional_id = v_me)
     order by a.starts_at desc
     limit 300;
end $$;
revoke execute on function public.sem_baixa(uuid, boolean) from public, anon;
grant execute on function public.sem_baixa(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- Avisos: 30 min depois do fim (um aviso agrupado por profissional) e
-- resumo no fim do expediente (com cópia para o dono)
-- ---------------------------------------------------------------------
do $$
declare
  v text;
begin
  select string_agg(quote_literal(k), ', ') into v from (
    select unnest(array['novo', 'desmarcado', 'remarcado', 'teste', 'lembrete', 'vaga', 'retorno', 'avaliacao',
                        'carrinho', 'nota_baixa', 'pacote', 'falha', 'suporte', 'limite_whatsapp',
                        'sem_baixa', 'resumo_baixa']) as k
    union
    select distinct kind from public.notifications
  ) t;
  alter table public.notifications drop constraint if exists notifications_kind_check;
  execute 'alter table public.notifications add constraint notifications_kind_check check (kind in (' || v || '))';
end $$;

create table if not exists private.sem_baixa_avisos (
  appointment_id uuid primary key references public.appointments(id) on delete cascade,
  at timestamptz not null default now()
);
create table if not exists private.sem_baixa_resumos (
  professional_id uuid not null references public.professionals(id) on delete cascade,
  day date not null,
  at timestamptz not null default now(),
  primary key (professional_id, day)
);

-- Quem recebe o aviso do profissional: ele (se tiver login); senão, os donos
create or replace function private.pro_targets(p_salon uuid, p_pro uuid)
returns table (user_id uuid, is_pro boolean)
language sql stable security definer set search_path = public as $$
  with pro_users as (
    select p.user_id from public.professionals p where p.id = p_pro and p.user_id is not null
    union
    select m.user_id from public.salon_members m where m.salon_id = p_salon and m.professional_id = p_pro
  )
  select user_id, true from pro_users
  union
  select m.user_id, false from public.salon_members m
   where m.salon_id = p_salon and m.role = 'owner' and not exists (select 1 from pro_users);
$$;

create or replace function private.sem_baixa_tick()
returns void
language plpgsql security definer set search_path = public, private as $$
declare
  g record;
  t record;
  v_tz text;
  v_today date;
  v_end timestamptz;
  v_names text;
  v_n int;
  v_pro text;
begin
  -- 1. Um aviso por profissional com os atendimentos que acabaram há 30 min
  --    ou mais e continuam sem baixa (cada atendimento avisa uma vez só).
  for g in
    select a.salon_id, a.professional_id, array_agg(a.id order by a.starts_at) as ids,
           string_agg(coalesce(nullif(split_part(trim(coalesce(a.for_name, c.name)), ' ', 1), ''), 'Cliente')
                      || ' ' || to_char(a.starts_at at time zone sl.timezone, 'HH24:MI'), ', ' order by a.starts_at) as list,
           count(*) as n, min(to_char(a.starts_at at time zone sl.timezone, 'YYYY-MM-DD')) as day
      from public.appointments a
      join public.salons sl on sl.id = a.salon_id
      left join public.clients c on c.id = a.client_id
     where a.extra_of is null
       and a.status in ('confirmed', 'completed')
       and a.ends_at <= now() - interval '30 minutes'
       and a.ends_at > now() - interval '12 hours'
       and a.starts_at >= sl.baixa_desde
       and not exists (select 1 from public.appointment_payments x where x.appointment_id = a.id)
       and not exists (select 1 from private.sem_baixa_avisos v where v.appointment_id = a.id)
     group by a.salon_id, a.professional_id
  loop
    insert into private.sem_baixa_avisos (appointment_id) select unnest(g.ids) on conflict do nothing;
    select name into v_pro from public.professionals where id = g.professional_id;
    for t in select * from private.pro_targets(g.salon_id, g.professional_id) loop
      insert into public.notifications (user_id, salon_id, appointment_id, kind, title, body, url)
      values (
        t.user_id, g.salon_id, case when g.n = 1 then g.ids[1] end, 'sem_baixa',
        case when g.n = 1 then 'Falta dar baixa no atendimento' else 'Falta dar baixa em ' || g.n || ' atendimentos' end,
        left(g.list || case when t.is_pro then '' else ' · com ' || coalesce(v_pro, 'profissional') end
             || ' · quando puder, toque para registrar o pagamento', 300),
        '/painel/agenda/sem-baixa'
      );
    end loop;
  end loop;

  -- 2. Resumo no fim do expediente (30 min depois do último horário de
  --    trabalho ou do último atendimento do dia), uma vez por dia.
  for g in
    select a.salon_id, a.professional_id, sl.timezone as tz,
           (now() at time zone sl.timezone)::date as today,
           max(a.ends_at) as last_end
      from public.appointments a
      join public.salons sl on sl.id = a.salon_id
     where a.extra_of is null
       and a.status in ('confirmed', 'completed')
       and a.starts_at >= greatest(sl.baixa_desde, ((now() at time zone sl.timezone)::date)::timestamp at time zone sl.timezone)
       and a.starts_at < (((now() at time zone sl.timezone)::date + 1)::timestamp at time zone sl.timezone)
       and not exists (select 1 from private.sem_baixa_resumos r
                        where r.professional_id = a.professional_id and r.day = (now() at time zone sl.timezone)::date)
     group by a.salon_id, a.professional_id, sl.timezone
  loop
    v_tz := coalesce(g.tz, 'America/Sao_Paulo');
    v_today := g.today;
    select max((v_today + w.end_time)::timestamp at time zone v_tz) into v_end
      from public.work_periods(g.professional_id, v_today) w;
    v_end := greatest(coalesce(v_end, g.last_end), g.last_end);
    continue when now() < v_end + interval '30 minutes';

    insert into private.sem_baixa_resumos (professional_id, day) values (g.professional_id, v_today)
    on conflict do nothing;

    select count(*), string_agg(coalesce(nullif(split_part(trim(coalesce(a.for_name, c.name)), ' ', 1), ''), 'Cliente')
                                || ' ' || to_char(a.starts_at at time zone v_tz, 'HH24:MI'), ', ' order by a.starts_at)
      into v_n, v_names
      from public.appointments a
      left join public.clients c on c.id = a.client_id
      join public.salons sl on sl.id = a.salon_id
     where a.professional_id = g.professional_id
       and a.extra_of is null
       and a.status in ('confirmed', 'completed')
       and a.starts_at >= greatest(sl.baixa_desde, (v_today::timestamp at time zone v_tz))
       and a.starts_at < ((v_today + 1)::timestamp at time zone v_tz)
       and a.ends_at <= now()
       and not exists (select 1 from public.appointment_payments x where x.appointment_id = a.id);
    continue when v_n = 0;

    select name into v_pro from public.professionals where id = g.professional_id;
    -- para o profissional (ou para os donos, se ele não tiver login)
    for t in select * from private.pro_targets(g.salon_id, g.professional_id) loop
      insert into public.notifications (user_id, salon_id, kind, title, body, url)
      values (
        t.user_id, g.salon_id, 'resumo_baixa',
        'Fim do dia: ' || v_n || case when v_n = 1 then ' atendimento sem baixa' else ' atendimentos sem baixa' end,
        left(v_names || case when t.is_pro then '' else ' · com ' || coalesce(v_pro, 'profissional') end
             || ' · dá para fechar agora ou amanhã', 300),
        '/painel/agenda/sem-baixa'
      );
    end loop;
    -- cópia para o dono (quando o aviso acima foi para o profissional)
    insert into public.notifications (user_id, salon_id, kind, title, body, url)
    select m.user_id, g.salon_id, 'resumo_baixa',
           coalesce(split_part(v_pro, ' ', 1), 'Profissional') || ': ' || v_n
             || case when v_n = 1 then ' atendimento sem baixa hoje' else ' atendimentos sem baixa hoje' end,
           left(v_names, 300), '/painel/agenda/sem-baixa'
      from public.salon_members m
     where m.salon_id = g.salon_id and m.role = 'owner'
       and exists (select 1 from private.pro_targets(g.salon_id, g.professional_id) x where x.is_pro)
       and not exists (select 1 from private.pro_targets(g.salon_id, g.professional_id) x where x.user_id = m.user_id);
  end loop;

  -- limpeza
  delete from private.sem_baixa_resumos where day < current_date - 7;
  delete from private.sem_baixa_avisos where at < now() - interval '3 days';
end $$;
revoke all on function private.sem_baixa_tick() from public;
revoke all on function private.pro_targets(uuid, uuid) from public;

-- Relógio: a cada 5 minutos (o envio ao celular sai na rodada das automações)
do $$
begin
  begin
    perform cron.schedule('agenda-sem-baixa', '*/5 * * * *', 'select private.sem_baixa_tick()');
  exception when others then
    raise notice 'pg_cron indisponível; os avisos de baixa não vão sair sozinhos: %', sqlerrm;
  end;
end $$;

-- Conferir (deve mostrar 1 linha com a tabela e as funções novas)
select
  to_regclass('public.appointment_payments') as tabela_baixas,
  to_regprocedure('public.register_payment(uuid, int, numeric, text, text, text, int, int, text, text, text)') as dar_baixa,
  to_regprocedure('public.sem_baixa(uuid, boolean)') as sem_baixa,
  (select count(*) from cron.job where jobname = 'agenda-sem-baixa') as relogio;
