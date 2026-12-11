-- Comissões v2 (Agenda Inteligente)
-- 1. Comissão congelada: o valor fica gravado no atendimento quando ele termina.
-- 2. Regra da casa: padrão do salão e regra por serviço para todos os profissionais.
-- 3. Modelo misto: valor fixo + porcentagem.
-- 4. Produto pela venda ou pelo lucro (venda − custo).
-- 5. Vales, descontos e bônus no extrato do profissional.
-- 6. Cortesia/permuta: atendimento sem cobrança, com comissão zero ou valor definido pelo dono.
-- Pode rodar mais de uma vez sem problema.

-- ---------------------------------------------------------------------
-- 1. Modelo misto (fixo + %) nas regras que já existem.
--    Profissional sem regra própria nos serviços (mode vazio) usa a regra da casa,
--    mas pode ter a própria % de produtos.
-- ---------------------------------------------------------------------
alter table public.professional_commissions alter column mode drop not null;
alter table public.professional_commissions alter column mode drop default;
alter table public.professional_commissions drop constraint if exists professional_commissions_mode_chk;
alter table public.professional_commissions add constraint professional_commissions_mode_chk check (
  (mode is null or mode in ('pct', 'fixed', 'mixed'))
  and (pct is null or (pct >= 0 and pct <= 100))
  and (fixed_cents is null or fixed_cents >= 0)
  and (product_pct is null or (product_pct >= 0 and product_pct <= 100))
  and ((mode = 'pct' and pct is not null)
    or (mode = 'fixed' and fixed_cents is not null)
    or (mode = 'mixed' and pct is not null and fixed_cents is not null)
    or (mode is null and product_pct is not null))
);

alter table public.service_commissions drop constraint if exists service_commissions_chk;
alter table public.service_commissions add constraint service_commissions_chk check (
  mode in ('pct', 'fixed', 'mixed')
  and (pct is null or (pct >= 0 and pct <= 100))
  and (fixed_cents is null or fixed_cents >= 0)
  and ((mode = 'pct' and pct is not null)
    or (mode = 'fixed' and fixed_cents is not null)
    or (mode = 'mixed' and pct is not null and fixed_cents is not null))
);

-- ---------------------------------------------------------------------
-- 2. Regra da casa (padrão do salão) + configurações de produto e cortesia
-- ---------------------------------------------------------------------
create table if not exists public.salon_commission_settings (
  salon_id uuid primary key references public.salons(id) on delete cascade,
  mode text,                                         -- null = salão sem regra padrão
  pct numeric(5,2),
  fixed_cents integer,
  product_pct numeric(5,2),                          -- % padrão sobre produtos
  product_base text not null default 'price',        -- 'price' = preço de venda, 'margin' = lucro
  courtesy_cents integer not null default 0,         -- comissão de atendimento cortesia/permuta
  updated_at timestamptz not null default now(),
  constraint salon_commission_settings_chk check (
    (mode is null or mode in ('pct', 'fixed', 'mixed'))
    and (pct is null or (pct >= 0 and pct <= 100))
    and (fixed_cents is null or fixed_cents >= 0)
    and (product_pct is null or (product_pct >= 0 and product_pct <= 100))
    and product_base in ('price', 'margin')
    and courtesy_cents >= 0
    and (mode is null
      or (mode = 'pct' and pct is not null)
      or (mode = 'fixed' and fixed_cents is not null)
      or (mode = 'mixed' and pct is not null and fixed_cents is not null))
  )
);
alter table public.salon_commission_settings enable row level security;

drop policy if exists "equipe vê a regra da casa" on public.salon_commission_settings;
create policy "equipe vê a regra da casa" on public.salon_commission_settings
  for select to authenticated using (public.is_salon_member(salon_id));
drop policy if exists "dono gerencia a regra da casa" on public.salon_commission_settings;
create policy "dono gerencia a regra da casa" on public.salon_commission_settings
  for all to authenticated
  using (public.is_salon_owner(salon_id)) with check (public.is_salon_owner(salon_id));

drop trigger if exists audit_salon_commission_settings on public.salon_commission_settings;
create trigger audit_salon_commission_settings after insert or update or delete on public.salon_commission_settings
  for each row execute function public.audit_row();

-- Regra da casa por serviço (vale para qualquer profissional sem regra própria)
create table if not exists public.house_service_commissions (
  service_id uuid primary key references public.services(id) on delete cascade,
  salon_id uuid not null references public.salons(id) on delete cascade,
  mode text not null,
  pct numeric(5,2),
  fixed_cents integer,
  updated_at timestamptz not null default now(),
  constraint house_service_commissions_chk check (
    mode in ('pct', 'fixed', 'mixed')
    and (pct is null or (pct >= 0 and pct <= 100))
    and (fixed_cents is null or fixed_cents >= 0)
    and ((mode = 'pct' and pct is not null)
      or (mode = 'fixed' and fixed_cents is not null)
      or (mode = 'mixed' and pct is not null and fixed_cents is not null))
  )
);
create index if not exists house_service_commissions_salon on public.house_service_commissions (salon_id);
alter table public.house_service_commissions enable row level security;

drop policy if exists "equipe vê a regra da casa por serviço" on public.house_service_commissions;
create policy "equipe vê a regra da casa por serviço" on public.house_service_commissions
  for select to authenticated using (public.is_salon_member(salon_id));
drop policy if exists "dono gerencia a regra da casa por serviço" on public.house_service_commissions;
create policy "dono gerencia a regra da casa por serviço" on public.house_service_commissions
  for all to authenticated
  using (public.is_salon_owner(salon_id)) with check (public.is_salon_owner(salon_id));

drop trigger if exists audit_house_service_commissions on public.house_service_commissions;
create trigger audit_house_service_commissions after insert or update or delete on public.house_service_commissions
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- 3. Comissão congelada e cortesia no atendimento; comissão congelada na venda
-- ---------------------------------------------------------------------
alter table public.appointments
  add column if not exists courtesy boolean not null default false,
  add column if not exists commission_cents integer,
  add column if not exists commission_rule jsonb,
  add column if not exists commission_frozen_at timestamptz;

alter table public.stock_movements
  add column if not exists commission_cents integer,
  add column if not exists commission_rule jsonb;

-- A auditoria não registra o congelamento da comissão (é automático), só as mudanças de verdade.
drop trigger if exists audit_appointments on public.appointments;
create trigger audit_appointments after insert or delete on public.appointments
  for each row execute function public.audit_row();
drop trigger if exists audit_appointments_update on public.appointments;
create trigger audit_appointments_update after update on public.appointments
  for each row
  when ((to_jsonb(old) - array['commission_cents', 'commission_rule', 'commission_frozen_at'])
        is distinct from (to_jsonb(new) - array['commission_cents', 'commission_rule', 'commission_frozen_at']))
  execute function public.audit_row();

-- Mudou o que define a comissão (valor, serviço, profissional, cortesia ou falta/cancelamento)?
-- Solta o valor congelado para ser calculado de novo.
create or replace function public.appointment_commission_unfreeze() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.commission_frozen_at is not null and (
       new.price_cents is distinct from old.price_cents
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

drop trigger if exists appointments_commission_unfreeze on public.appointments;
create trigger appointments_commission_unfreeze before update on public.appointments
  for each row execute function public.appointment_commission_unfreeze();

-- Venda: guarda também o custo do produto na hora (para comissão sobre o lucro).
create or replace function public.stock_movement_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p public.products;
begin
  select * into p from public.products where id = new.product_id for update;
  if p.id is null or p.salon_id <> new.salon_id then
    raise exception 'Produto não encontrado neste salão.';
  end if;
  if new.professional_id is not null
     and not exists (select 1 from public.professionals where id = new.professional_id and salon_id = new.salon_id) then
    raise exception 'Profissional não é deste salão.';
  end if;
  if new.client_id is not null
     and not exists (select 1 from public.clients where id = new.client_id and salon_id = new.salon_id) then
    raise exception 'Cliente não é deste salão.';
  end if;
  if new.kind in ('venda', 'uso', 'perda') and p.quantity + new.quantity < 0 then
    raise exception 'Estoque insuficiente: só há % unidade(s) de %.', p.quantity, p.name;
  end if;
  new.product_name := p.name;
  new.balance_after := p.quantity + new.quantity;
  if new.kind = 'venda' and new.unit_price_cents is null then new.unit_price_cents := p.price_cents; end if;
  if new.kind in ('entrada', 'venda') and new.unit_cost_cents is null then new.unit_cost_cents := p.cost_cents; end if;
  new.commission_cents := null;
  new.commission_rule := null;
  new.created_by := auth.uid();
  return new;
end $$;
revoke execute on function public.stock_movement_before() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Cálculo (mesma ordem do app):
--    1º regra do profissional para o serviço, 2º regra geral do profissional,
--    3º regra da casa para o serviço, 4º regra padrão da casa.
-- ---------------------------------------------------------------------
create or replace function public._commission_rule(p_pro uuid, p_service uuid, p_salon uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(
    (select jsonb_build_object('mode', mode, 'pct', pct, 'fixed_cents', fixed_cents, 'source', 'pro_service')
       from public.service_commissions where professional_id = p_pro and service_id = p_service),
    (select jsonb_build_object('mode', mode, 'pct', pct, 'fixed_cents', fixed_cents, 'source', 'pro')
       from public.professional_commissions where professional_id = p_pro and mode is not null),
    (select jsonb_build_object('mode', mode, 'pct', pct, 'fixed_cents', fixed_cents, 'source', 'house_service')
       from public.house_service_commissions where service_id = p_service and salon_id = p_salon),
    (select jsonb_build_object('mode', mode, 'pct', pct, 'fixed_cents', fixed_cents, 'source', 'house')
       from public.salon_commission_settings where salon_id = p_salon and mode is not null)
  )
$$;

create or replace function public._commission_apply(p_rule jsonb, p_base integer)
returns integer language sql immutable set search_path = public as $$
  select case p_rule->>'mode'
    when 'fixed' then coalesce((p_rule->>'fixed_cents')::int, 0)
    when 'pct' then round(p_base * coalesce((p_rule->>'pct')::numeric, 0) / 100)::int
    when 'mixed' then coalesce((p_rule->>'fixed_cents')::int, 0)
                      + round(p_base * coalesce((p_rule->>'pct')::numeric, 0) / 100)::int
  end
$$;

revoke execute on function public._commission_rule(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public._commission_apply(jsonb, integer) from public, anon, authenticated;

-- Grava a comissão de todo atendimento já terminado (e de toda venda) que ainda não tem valor.
-- Chamado pelo app antes de mostrar o extrato e antes de o dono mudar uma regra.
-- Atendimento sem nenhuma regra fica em aberto: recebe a regra quando ela for criada.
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
    select a.id, r.rule, a.price_cents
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
-- 5. Vales, descontos e bônus do profissional
-- ---------------------------------------------------------------------
create table if not exists public.commission_adjustments (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  professional_id uuid not null references public.professionals(id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('vale', 'desconto', 'bonus')),
  amount_cents integer not null check (amount_cents > 0),
  note text check (note is null or length(note) <= 300),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists commission_adjustments_pro on public.commission_adjustments (professional_id, day);
create index if not exists commission_adjustments_salon on public.commission_adjustments (salon_id, day);
alter table public.commission_adjustments enable row level security;

drop policy if exists "dono gerencia vales" on public.commission_adjustments;
create policy "dono gerencia vales" on public.commission_adjustments
  for all to authenticated
  using (public.is_salon_owner(salon_id)) with check (public.is_salon_owner(salon_id));
drop policy if exists "profissional vê os próprios vales" on public.commission_adjustments;
create policy "profissional vê os próprios vales" on public.commission_adjustments
  for select to authenticated
  using (public.my_professional_id(salon_id) = professional_id or public.has_permission(salon_id, 'faturamento'));

drop trigger if exists audit_commission_adjustments on public.commission_adjustments;
create trigger audit_commission_adjustments after insert or update or delete on public.commission_adjustments
  for each row execute function public.audit_row();

-- Congela tudo o que já terminou, com as regras de hoje (o mesmo valor que o app já mostrava).
do $$
declare r record;
begin
  for r in select id from public.salons loop
    perform public.freeze_commissions(r.id);
  end loop;
end $$;
