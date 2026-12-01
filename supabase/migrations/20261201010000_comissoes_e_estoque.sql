-- =====================================================================
-- Comissões (porcentagem ou valor fixo, com exceção por serviço),
-- pagamentos de comissão ao profissional e controle de estoque.
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Regra padrão do profissional: % do valor OU valor fixo por atendimento
--    + % sobre os produtos que ele vender.
-- ---------------------------------------------------------------------
alter table public.professional_commissions
  add column if not exists mode text not null default 'pct',
  add column if not exists fixed_cents integer,
  add column if not exists product_pct numeric(5,2);
alter table public.professional_commissions alter column pct drop not null;

alter table public.professional_commissions drop constraint if exists professional_commissions_mode_chk;
alter table public.professional_commissions add constraint professional_commissions_mode_chk check (
  mode in ('pct', 'fixed')
  and (fixed_cents is null or fixed_cents >= 0)
  and (product_pct is null or (product_pct >= 0 and product_pct <= 100))
  and ((mode = 'pct' and pct is not null) or (mode = 'fixed' and fixed_cents is not null))
);

-- ---------------------------------------------------------------------
-- 2. Exceção por serviço (ex.: corte = R$ 15 fixo, química = 30%)
-- ---------------------------------------------------------------------
create table if not exists public.service_commissions (
  professional_id uuid not null references public.professionals(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  salon_id uuid not null references public.salons(id) on delete cascade,
  mode text not null,
  pct numeric(5,2),
  fixed_cents integer,
  updated_at timestamptz not null default now(),
  primary key (professional_id, service_id),
  constraint service_commissions_chk check (
    mode in ('pct', 'fixed')
    and (pct is null or (pct >= 0 and pct <= 100))
    and (fixed_cents is null or fixed_cents >= 0)
    and ((mode = 'pct' and pct is not null) or (mode = 'fixed' and fixed_cents is not null))
  )
);
create index if not exists service_commissions_salon on public.service_commissions (salon_id);
alter table public.service_commissions enable row level security;

drop policy if exists "dono gerencia comissões por serviço" on public.service_commissions;
create policy "dono gerencia comissões por serviço" on public.service_commissions
  for all to authenticated
  using (public.is_salon_owner(salon_id)) with check (public.is_salon_owner(salon_id));
drop policy if exists "profissional vê as próprias comissões por serviço" on public.service_commissions;
create policy "profissional vê as próprias comissões por serviço" on public.service_commissions
  for select to authenticated
  using (public.my_professional_id(salon_id) = professional_id or public.has_permission(salon_id, 'faturamento'));

drop trigger if exists audit_service_commissions on public.service_commissions;
create trigger audit_service_commissions after insert or update or delete on public.service_commissions
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- 3. Pagamentos de comissão (o "acerto" com o profissional)
-- ---------------------------------------------------------------------
create table if not exists public.commission_payouts (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  professional_id uuid not null references public.professionals(id) on delete cascade,
  period_from date not null,
  period_to date not null,
  amount_cents integer not null check (amount_cents > 0),
  method text check (method is null or length(method) <= 40),
  note text check (note is null or length(note) <= 300),
  paid_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  check (period_to >= period_from)
);
create index if not exists commission_payouts_pro on public.commission_payouts (professional_id, period_from);
create index if not exists commission_payouts_salon on public.commission_payouts (salon_id, paid_at desc);
alter table public.commission_payouts enable row level security;

drop policy if exists "dono gerencia pagamentos de comissão" on public.commission_payouts;
create policy "dono gerencia pagamentos de comissão" on public.commission_payouts
  for all to authenticated
  using (public.is_salon_owner(salon_id)) with check (public.is_salon_owner(salon_id));
drop policy if exists "profissional vê os próprios pagamentos" on public.commission_payouts;
create policy "profissional vê os próprios pagamentos" on public.commission_payouts
  for select to authenticated
  using (public.my_professional_id(salon_id) = professional_id or public.has_permission(salon_id, 'faturamento'));

drop trigger if exists audit_commission_payouts on public.commission_payouts;
create trigger audit_commission_payouts after insert or update or delete on public.commission_payouts
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- 4. Produtos (estoque)
-- ---------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  brand text check (brand is null or length(brand) <= 80),
  category text check (category is null or length(category) <= 60),
  sku text check (sku is null or length(sku) <= 60),
  cost_cents integer not null default 0 check (cost_cents >= 0),
  price_cents integer not null default 0 check (price_cents >= 0),
  quantity integer not null default 0,
  min_quantity integer not null default 0 check (min_quantity >= 0),
  for_sale boolean not null default true,     -- false = só uso interno (ex.: tinta, acetona)
  active boolean not null default true,
  low boolean generated always as (active and quantity <= min_quantity) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists products_salon on public.products (salon_id, name);
create index if not exists products_low on public.products (salon_id) where low;
alter table public.products enable row level security;

drop policy if exists "estoque vê produtos" on public.products;
create policy "estoque vê produtos" on public.products
  for select to authenticated using (public.has_permission(salon_id, 'estoque'));
drop policy if exists "estoque cria produtos" on public.products;
create policy "estoque cria produtos" on public.products
  for insert to authenticated with check (public.has_permission(salon_id, 'estoque'));
drop policy if exists "estoque edita produtos" on public.products;
create policy "estoque edita produtos" on public.products
  for update to authenticated
  using (public.has_permission(salon_id, 'estoque')) with check (public.has_permission(salon_id, 'estoque'));
drop policy if exists "dono apaga produtos" on public.products;
create policy "dono apaga produtos" on public.products
  for delete to authenticated using (public.is_salon_owner(salon_id));

drop trigger if exists audit_products on public.products;
create trigger audit_products after insert or delete or update of name, brand, category, sku, cost_cents, price_cents, min_quantity, for_sale, active
  on public.products for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- 5. Movimentações de estoque (entrada, venda, uso no salão, perda, ajuste)
--    quantity é o quanto muda: entrada +, venda/uso/perda -, ajuste +/-.
--    O saldo do produto é atualizado sozinho.
-- ---------------------------------------------------------------------
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  product_name text not null default '',
  kind text not null check (kind in ('entrada', 'venda', 'uso', 'perda', 'ajuste')),
  quantity integer not null check (quantity <> 0),
  unit_price_cents integer check (unit_price_cents is null or unit_price_cents >= 0),
  unit_cost_cents integer check (unit_cost_cents is null or unit_cost_cents >= 0),
  professional_id uuid references public.professionals(id) on delete set null,
  client_id uuid references public.clients(id) on delete set null,
  note text check (note is null or length(note) <= 300),
  balance_after integer,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (
    (kind = 'entrada' and quantity > 0)
    or (kind in ('venda', 'uso', 'perda') and quantity < 0)
    or kind = 'ajuste'
  )
);
create index if not exists stock_movements_product on public.stock_movements (product_id, created_at desc);
create index if not exists stock_movements_salon on public.stock_movements (salon_id, created_at desc);
create index if not exists stock_movements_pro on public.stock_movements (professional_id, created_at) where kind = 'venda';
alter table public.stock_movements enable row level security;

drop policy if exists "estoque vê movimentações e profissional as vendas dele" on public.stock_movements;
create policy "estoque vê movimentações e profissional as vendas dele" on public.stock_movements
  for select to authenticated
  using (
    public.has_permission(salon_id, 'estoque')
    or public.has_permission(salon_id, 'faturamento')
    or (kind = 'venda' and professional_id = public.my_professional_id(salon_id))
  );
drop policy if exists "estoque registra movimentações" on public.stock_movements;
create policy "estoque registra movimentações" on public.stock_movements
  for insert to authenticated with check (public.has_permission(salon_id, 'estoque'));
drop policy if exists "dono desfaz movimentações" on public.stock_movements;
create policy "dono desfaz movimentações" on public.stock_movements
  for delete to authenticated using (public.is_salon_owner(salon_id));

-- Antes de gravar: confere o salão, guarda o nome do produto e não deixa vender mais do que tem.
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
  if new.kind = 'entrada' and new.unit_cost_cents is null then new.unit_cost_cents := p.cost_cents; end if;
  new.created_by := auth.uid();
  return new;
end $$;

-- Depois de gravar ou desfazer: atualiza o saldo (e o custo, se a entrada trouxe custo novo).
create or replace function public.stock_movement_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.products
       set quantity = quantity + new.quantity,
           cost_cents = case when new.kind = 'entrada' and new.unit_cost_cents is not null then new.unit_cost_cents else cost_cents end,
           updated_at = now()
     where id = new.product_id;
    return new;
  else
    update public.products set quantity = quantity - old.quantity, updated_at = now() where id = old.product_id;
    return old;
  end if;
end $$;

revoke execute on function public.stock_movement_before() from public, anon, authenticated;
revoke execute on function public.stock_movement_after() from public, anon, authenticated;

drop trigger if exists stock_movements_before on public.stock_movements;
create trigger stock_movements_before before insert on public.stock_movements
  for each row execute function public.stock_movement_before();
drop trigger if exists stock_movements_after on public.stock_movements;
create trigger stock_movements_after after insert or delete on public.stock_movements
  for each row execute function public.stock_movement_after();
drop trigger if exists audit_stock_movements on public.stock_movements;
create trigger audit_stock_movements after insert or delete on public.stock_movements
  for each row execute function public.audit_row();
