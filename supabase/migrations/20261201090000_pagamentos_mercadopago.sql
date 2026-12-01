-- =====================================================================
-- Etapa: pagamentos online pelo Mercado Pago
--
-- 1. Conta de recebimento do salão: o dono conecta a conta Mercado Pago
--    dele (autorização OAuth). Os tokens ficam em private.salon_mp_accounts
--    (já existe) e só o servidor do app lê, com o segredo dele.
-- 2. Sinal por serviço: o dono escolhe quais serviços pedem sinal
--    (valor fixo ou %). O horário fica reservado 30 min até o PIX cair.
-- 3. Carrinho (checkouts): todo pagamento começa como um carrinho. Os
--    que ficam parados aparecem para o dono chamar o cliente.
-- 4. Pacotes vendidos online e Clube de assinatura (cobrança mensal no
--    cartão). Mensalidade atrasada bloqueia o agendamento pelo link.
-- 5. Taxa da plataforma (take rate) por salão, definida pelo
--    administrador. Em PIX/cartão avulso o Mercado Pago separa sozinho
--    (application_fee / marketplace_fee). Nas mensalidades do clube o MP
--    não separa: o valor fica registrado como "a cobrar na licença".
--
-- Nada é apagado. Pode rodar mais de uma vez.
-- =====================================================================

create schema if not exists private;
create table if not exists private.app_secrets (
  name  text primary key,
  value text not null
);

-- ---------------------------------------------------------------------
-- Segredo do servidor de pagamentos (o banco guarda só o sha256)
-- ---------------------------------------------------------------------
create or replace function private.check_payments_secret(p_secret text)
returns void language plpgsql security definer set search_path = private, extensions as $$
begin
  if p_secret is null or not exists (
    select 1 from private.app_secrets
     where name = 'payments_sha256' and value = encode(extensions.digest(p_secret, 'sha256'), 'hex')
  ) then
    raise exception 'forbidden';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Taxa da plataforma por salão (o administrador define)
-- ---------------------------------------------------------------------
alter table public.salon_licenses
  add column if not exists take_rate_pct numeric(4,2) not null default 1.50
    check (take_rate_pct between 0 and 10);

-- ---------------------------------------------------------------------
-- Conta de recebimento do salão
-- ---------------------------------------------------------------------
create table if not exists public.salon_payment_accounts (
  salon_id        uuid primary key references public.salons(id) on delete cascade,
  gateway         text not null default 'mercadopago' check (gateway in ('mercadopago')),
  account_id      text,                -- user_id do vendedor no Mercado Pago
  status          text not null default 'active' check (status in ('active', 'disabled', 'error')),
  status_detail   text check (char_length(status_detail) <= 300),
  holder_name     text check (char_length(holder_name) <= 120),
  live_mode       boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
alter table public.salon_payment_accounts enable row level security;
drop policy if exists "dono e admin veem a conta de pagamento" on public.salon_payment_accounts;
create policy "dono e admin veem a conta de pagamento" on public.salon_payment_accounts
  for select to authenticated using (public.is_salon_owner(salon_id) or public.is_platform_admin());

-- tokens do Mercado Pago de cada salão: private.salon_mp_accounts (etapa do sinal)
create table if not exists private.salon_mp_accounts (
  salon_id       uuid primary key references public.salons(id) on delete cascade,
  mp_user_id     text,
  access_token   text,
  refresh_token  text,
  public_key     text,
  expires_at     timestamptz,
  connected_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Sinal por serviço
-- ---------------------------------------------------------------------
alter table public.services
  add column if not exists deposit_kind  text check (deposit_kind in ('fixed', 'percent')),
  add column if not exists deposit_value int  check (deposit_value > 0);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'services_deposit_percent_max') then
    alter table public.services add constraint services_deposit_percent_max
      check (deposit_kind is distinct from 'percent' or deposit_value <= 100);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Pacotes: venda online e Clube (cobrança mensal)
-- ---------------------------------------------------------------------
alter table public.packages
  add column if not exists sell_online boolean not null default false,
  add column if not exists recurring   boolean not null default false;

create table if not exists public.club_memberships (
  id                      uuid primary key default gen_random_uuid(),
  salon_id                uuid not null references public.salons(id) on delete cascade,
  client_id               uuid not null references public.clients(id) on delete cascade,
  user_id                 uuid references auth.users(id) on delete set null,
  package_id              uuid references public.packages(id) on delete set null,
  name                    text not null,
  price_cents             int  not null check (price_cents > 0),
  status                  text not null default 'pending'
                          check (status in ('pending', 'active', 'overdue', 'cancelled')),
  gateway_subscription_id text unique,
  next_due                date,
  started_at              timestamptz,
  cancelled_at            timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index if not exists club_memberships_salon on public.club_memberships (salon_id, status);
create index if not exists club_memberships_client on public.club_memberships (client_id);
create unique index if not exists club_memberships_one_live
  on public.club_memberships (client_id, package_id) where status in ('pending', 'active', 'overdue');
alter table public.club_memberships enable row level security;
drop policy if exists "equipe e o próprio cliente veem o clube" on public.club_memberships;
create policy "equipe e o próprio cliente veem o clube" on public.club_memberships
  for select to authenticated using (user_id = auth.uid() or public.is_salon_member(salon_id));

-- ---------------------------------------------------------------------
-- Carrinho / checkout
-- ---------------------------------------------------------------------
create table if not exists public.checkouts (
  id                      uuid primary key default gen_random_uuid(),
  salon_id                uuid not null references public.salons(id) on delete cascade,
  client_id               uuid references public.clients(id) on delete set null,
  user_id                 uuid references auth.users(id) on delete set null,
  kind                    text not null check (kind in ('deposit', 'package', 'club')),
  appointment_id          uuid references public.appointments(id) on delete set null,
  package_id              uuid references public.packages(id) on delete set null,
  membership_id           uuid references public.club_memberships(id) on delete set null,
  description             text not null check (char_length(description) <= 200),
  amount_cents            int  not null check (amount_cents > 0),
  status                  text not null default 'open'
                          check (status in ('open', 'awaiting_payment', 'paid', 'expired', 'cancelled', 'refunded')),
  billing_type            text check (billing_type in ('PIX', 'CREDIT_CARD', 'UNDEFINED')),
  gateway_payment_id      text unique,
  gateway_subscription_id text,
  invoice_url             text,
  pix_payload             text,
  pix_qr_image            text,
  pix_expires_at          timestamptz,
  recovery_sent_at        timestamptz,
  paid_at                 timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index if not exists checkouts_salon on public.checkouts (salon_id, created_at desc);
create index if not exists checkouts_user on public.checkouts (user_id, created_at desc);
create index if not exists checkouts_appointment on public.checkouts (appointment_id);
alter table public.checkouts enable row level security;
drop policy if exists "dono, financeiro e o próprio cliente veem carrinhos" on public.checkouts;
create policy "dono, financeiro e o próprio cliente veem carrinhos" on public.checkouts
  for select to authenticated using (
    user_id = auth.uid()
    or public.is_salon_owner(salon_id)
    or coalesce(public.has_permission(salon_id, 'faturamento'), false)
  );

-- ---------------------------------------------------------------------
-- Pagamentos: colunas do gateway e da taxa da plataforma
-- ---------------------------------------------------------------------
alter table public.payments
  add column if not exists gateway            text not null default 'mercadopago',
  add column if not exists gateway_payment_id text,
  add column if not exists checkout_id        uuid references public.checkouts(id) on delete set null,
  add column if not exists membership_id      uuid references public.club_memberships(id) on delete set null,
  add column if not exists net_cents          int,
  add column if not exists platform_fee_cents int,
  add column if not exists fee_collected      boolean not null default true,
  add column if not exists due_date           date;
create unique index if not exists payments_gateway_payment_id on public.payments (gateway_payment_id);
alter table public.payments drop constraint if exists payments_kind_check;
alter table public.payments add constraint payments_kind_check
  check (kind in ('deposit', 'package', 'full', 'club'));

-- ---------------------------------------------------------------------
-- Sinal exigido: regra do serviço, senão os períodos com sinal
-- ---------------------------------------------------------------------
create or replace function public.deposit_for(p_salon uuid, p_service uuid, p_starts_at timestamptz, p_price_cents int)
returns int
language plpgsql stable security definer set search_path = public as $$
declare
  v int;
  sv public.services;
begin
  if not coalesce((select payments_enabled from public.salons where id = p_salon), false) then return null; end if;
  if coalesce(p_price_cents, 0) <= 0 then return null; end if;
  select * into sv from public.services where id = p_service;
  if sv.deposit_kind = 'fixed' then
    v := least(sv.deposit_value, p_price_cents);
  elsif sv.deposit_kind = 'percent' then
    v := round(p_price_cents * sv.deposit_value / 100.0)::int;
  else
    v := public.deposit_required(p_salon, p_starts_at, p_price_cents);
  end if;
  if v is null or v <= 0 then return null; end if;
  -- mínimo de R$ 5,00 por cobrança (abaixo disso as taxas não compensam)
  if v < 500 then
    if p_price_cents < 500 then return null; end if;
    v := 500;
  end if;
  return v;
end $$;

-- Cliente do salão ligado à conta logada (cria pelo WhatsApp do perfil)
create or replace function private.client_for_user(p_salon uuid)
returns public.clients
language plpgsql security definer set search_path = public as $$
declare
  c public.clients;
  meta jsonb;
  v_phone text;
  v_name text;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta para continuar'; end if;
  select * into c from public.clients where salon_id = p_salon and user_id = auth.uid() order by created_at limit 1;
  if found then return c; end if;
  select raw_user_meta_data into meta from auth.users where id = auth.uid();
  v_phone := regexp_replace(coalesce(meta->>'phone', ''), '\D', '', 'g');
  v_name := left(nullif(trim(coalesce(meta->>'name', meta->>'full_name', '')), ''), 80);
  if v_phone = '' then raise exception 'Cadastre seu WhatsApp no seu perfil para continuar'; end if;
  if v_phone !~ '^55' then v_phone := '55' || v_phone; end if;
  if v_phone !~ '^55[0-9]{10,11}$' then raise exception 'Confira o WhatsApp do seu perfil'; end if;
  insert into public.clients (salon_id, phone, name, user_id)
  values (p_salon, v_phone, v_name, auth.uid())
  on conflict (salon_id, phone) do update
     set name = coalesce(public.clients.name, excluded.name),
         user_id = coalesce(public.clients.user_id, excluded.user_id)
  returning * into c;
  return c;
end $$;

-- ---------------------------------------------------------------------
-- Agendamento pelo link: sinal por serviço, carrinho e bloqueio do clube
-- (mesma assinatura de antes; mantém as travas contra robôs)
-- ---------------------------------------------------------------------
create or replace function public.book_as_guest(
  p_professional uuid, p_service uuid, p_starts_at timestamptz, p_name text, p_phone text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_salon uuid;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_client public.clients;
  v_appt public.appointments;
  v_deposit int;
  v_service_name text;
begin
  if v_name is null or char_length(v_name) < 2 then raise exception 'Informe seu nome'; end if;
  if char_length(v_name) > 80 then raise exception 'Nome muito longo'; end if;
  if v_phone !~ '^55' then v_phone := '55' || v_phone; end if;
  if v_phone !~ '^55[0-9]{10,11}$' then
    raise exception 'Telefone inválido. Use DDD + número, ex.: 11 99999-9999';
  end if;

  select salon_id into v_salon from public.professionals where id = p_professional;
  if v_salon is null then raise exception 'Profissional não encontrado'; end if;

  if (select count(*) from public.appointments
       where salon_id = v_salon and source = 'client'
         and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Muitos agendamentos agora. Tente de novo em alguns minutos ou fale com o salão pelo WhatsApp.';
  end if;

  insert into public.clients (salon_id, phone, name)
  values (v_salon, v_phone, v_name)
  on conflict (salon_id, phone) do update
     set name = coalesce(public.clients.name, excluded.name)
  returning * into v_client;

  -- Clube com mensalidade atrasada: agenda pelo link só depois de pagar
  if exists (select 1 from public.club_memberships m
              where m.client_id = v_client.id and m.status = 'overdue') then
    raise exception 'A mensalidade do seu clube de assinatura está em atraso. Regularize em Minha conta para voltar a agendar, ou fale com o salão.';
  end if;

  if (select count(*) from public.appointments
       where client_id = v_client.id and status = 'confirmed' and starts_at > now()
         and not (payment_status is not distinct from 'pending' and hold_expires_at < now())) >= 3 then
    raise exception 'Você já tem 3 horários marcados. Fale com o salão pelo WhatsApp.';
  end if;

  v_appt := public._insert_appointment(p_professional, p_service, p_starts_at, v_client.id, 'client');

  v_deposit := public.deposit_for(v_salon, p_service, v_appt.starts_at, v_appt.price_cents);
  if v_deposit is not null and v_deposit > 0 then
    update public.appointments
       set deposit_cents = v_deposit, payment_status = 'pending', hold_expires_at = now() + interval '30 minutes'
     where id = v_appt.id;
    select name into v_service_name from public.services where id = p_service;
    insert into public.checkouts (salon_id, client_id, user_id, kind, appointment_id, description, amount_cents)
    values (v_salon, v_client.id, auth.uid(), 'deposit', v_appt.id,
            left('Sinal: ' || coalesce(v_service_name, 'agendamento'), 200), v_deposit);
  end if;

  return v_appt.manage_token;
end $$;

-- Desmarcou / reserva venceu: o carrinho do sinal fecha junto
create or replace function private.checkout_follow_appointment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.checkouts
       set status = case when new.payment_status = 'expired' then 'expired' else 'cancelled' end,
           updated_at = now()
     where appointment_id = new.id and status in ('open', 'awaiting_payment');
  end if;
  return new;
end $$;
drop trigger if exists checkout_follow_appointment on public.appointments;
create trigger checkout_follow_appointment after update of status on public.appointments
  for each row execute function private.checkout_follow_appointment();

-- Remarcou com sinal pago: o pagamento e o carrinho acompanham o horário novo
create or replace function private.checkout_follow_reschedule() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.payment_status = 'paid' and old.payment_status is distinct from 'paid' and new.deposit_cents is not null then
    update public.checkouts c set appointment_id = new.id, updated_at = now()
      from public.appointments o
     where c.appointment_id = o.id and o.client_id = new.client_id and o.id <> new.id
       and o.status = 'cancelled' and o.cancel_reason = 'Remarcado pelo cliente'
       and c.status = 'paid' and o.cancelled_at > now() - interval '1 minute';
  end if;
  return new;
end $$;
drop trigger if exists checkout_follow_reschedule on public.appointments;
create trigger checkout_follow_reschedule after update of payment_status on public.appointments
  for each row execute function private.checkout_follow_reschedule();

-- Sinal do agendamento pelo link pessoal (para a tela do agendamento)
create or replace function public.deposit_checkout_by_token(p_token uuid)
returns table (checkout_id uuid, amount_cents int, status text, payment_status text, hold_expires_at timestamptz, refund_hours int)
language sql stable security definer set search_path = public as $$
  select c.id, c.amount_cents, c.status, a.payment_status, a.hold_expires_at, s.deposit_refund_hours
    from public.appointments a
    join public.salons s on s.id = a.salon_id
    join public.checkouts c on c.appointment_id = a.id and c.kind = 'deposit'
   where a.manage_token = p_token
   order by c.created_at desc
   limit 1;
$$;

-- Tela de pagamento (o id do carrinho funciona como link secreto)
create or replace function public.checkout_view(p_id uuid)
returns table (
  id uuid, kind text, status text, description text, amount_cents int, billing_type text,
  invoice_url text, pix_payload text, pix_qr_image text, pix_expires_at timestamptz,
  salon_name text, salon_slug text, salon_whatsapp text, manage_token uuid, hold_expires_at timestamptz,
  client_name text, created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select c.id, c.kind, c.status, c.description, c.amount_cents, c.billing_type,
         c.invoice_url, c.pix_payload, c.pix_qr_image, c.pix_expires_at,
         s.name, s.slug, s.whatsapp, a.manage_token, a.hold_expires_at,
         cl.name, c.created_at
    from public.checkouts c
    join public.salons s on s.id = c.salon_id
    left join public.appointments a on a.id = c.appointment_id
    left join public.clients cl on cl.id = c.client_id
   where c.id = p_id;
$$;

-- ---------------------------------------------------------------------
-- Cliente logado: comprar pacote online / assinar o clube
-- ---------------------------------------------------------------------
create or replace function public.start_package_checkout(p_package uuid)
returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  pk public.packages;
  c public.clients;
  v_id uuid;
  v_member uuid;
begin
  select * into pk from public.packages where id = p_package and active;
  if not found then raise exception 'Pacote não encontrado'; end if;
  if not coalesce((select payments_enabled from public.salons where id = pk.salon_id), false) then
    raise exception 'Este salão ainda não recebe pagamentos pelo app';
  end if;
  if not (pk.sell_online or pk.recurring) then raise exception 'Este pacote é vendido só no salão'; end if;
  if pk.price_cents < 500 then raise exception 'Valor mínimo para pagar pelo app é R$ 5,00'; end if;
  if not exists (select 1 from public.package_items where package_id = pk.id) then
    raise exception 'Este pacote ainda não tem serviços';
  end if;
  c := private.client_for_user(pk.salon_id);

  -- carrinho aberto do mesmo pacote: continua de onde parou
  select id into v_id from public.checkouts
   where client_id = c.id and package_id = pk.id and status in ('open', 'awaiting_payment')
     and created_at > now() - interval '2 days'
   order by created_at desc limit 1;
  if v_id is not null then return v_id; end if;

  if pk.recurring then
    if exists (select 1 from public.club_memberships
                where client_id = c.id and package_id = pk.id and status in ('active', 'overdue')) then
      raise exception 'Você já faz parte deste clube';
    end if;
    delete from public.club_memberships where client_id = c.id and package_id = pk.id and status = 'pending';
    insert into public.club_memberships (salon_id, client_id, user_id, package_id, name, price_cents)
    values (pk.salon_id, c.id, auth.uid(), pk.id, pk.name, pk.price_cents)
    returning id into v_member;
  end if;

  insert into public.checkouts (salon_id, client_id, user_id, kind, package_id, membership_id, description, amount_cents)
  values (pk.salon_id, c.id, auth.uid(), case when pk.recurring then 'club' else 'package' end, pk.id, v_member,
          left(case when pk.recurring then 'Clube: ' else 'Pacote: ' end || pk.name, 200), pk.price_cents)
  returning id into v_id;
  return v_id;
end $$;

-- Cliente desiste do carrinho
create or replace function public.cancel_my_checkout(p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare c public.checkouts;
begin
  select * into c from public.checkouts where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'Pagamento não encontrado'; end if;
  if c.status not in ('open', 'awaiting_payment') then raise exception 'Este pagamento não pode mais ser cancelado'; end if;
  if c.kind = 'deposit' then raise exception 'Para desistir do sinal, desmarque o horário'; end if;
  update public.checkouts set status = 'cancelled', updated_at = now() where id = c.id;
  if c.membership_id is not null then
    update public.club_memberships set status = 'cancelled', cancelled_at = now(), updated_at = now()
     where id = c.membership_id and status = 'pending';
  end if;
end $$;

-- Pagamentos e assinaturas do cliente logado (todos os salões)
create or replace function public.my_checkouts()
returns table (id uuid, kind text, status text, description text, amount_cents int, created_at timestamptz,
               paid_at timestamptz, salon_name text, salon_slug text, manage_token uuid)
language sql stable security definer set search_path = public as $$
  select c.id, c.kind, c.status, c.description, c.amount_cents, c.created_at, c.paid_at, s.name, s.slug, a.manage_token
    from public.checkouts c
    join public.salons s on s.id = c.salon_id
    left join public.appointments a on a.id = c.appointment_id
    left join public.clients cl on cl.id = c.client_id
   where auth.uid() is not null and (c.user_id = auth.uid() or cl.user_id = auth.uid())
   order by c.created_at desc
   limit 50;
$$;

create or replace function public.my_club_memberships()
returns table (id uuid, name text, status text, price_cents int, next_due date, started_at timestamptz,
               salon_name text, salon_slug text, open_checkout uuid)
language sql stable security definer set search_path = public as $$
  select m.id, m.name, m.status, m.price_cents, m.next_due, m.started_at, s.name, s.slug,
         (select c.id from public.checkouts c where c.membership_id = m.id and c.status in ('open', 'awaiting_payment')
           order by c.created_at desc limit 1)
    from public.club_memberships m
    join public.salons s on s.id = m.salon_id
    join public.clients cl on cl.id = m.client_id
   where auth.uid() is not null and (m.user_id = auth.uid() or cl.user_id = auth.uid())
     and m.status <> 'pending'
   order by m.created_at desc;
$$;

-- Dono marca que chamou o cliente do carrinho parado
create or replace function public.mark_checkout_recovery(p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.checkouts set recovery_sent_at = now(), updated_at = now()
   where id = p_id and (public.is_salon_owner(salon_id) or coalesce(public.has_permission(salon_id, 'faturamento'), false));
  if not found then raise exception 'Sem permissão'; end if;
end $$;

-- Administrador: taxa da plataforma e volume por salão
create or replace function public.admin_set_take_rate(p_salon uuid, p_pct numeric)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  if p_pct is null or p_pct < 0 or p_pct > 10 then raise exception 'Use uma taxa entre 0 e 10%%.'; end if;
  insert into public.salon_licenses (salon_id) values (p_salon) on conflict (salon_id) do nothing;
  update public.salon_licenses set take_rate_pct = round(p_pct, 2), updated_at = now() where salon_id = p_salon;
end $$;

create or replace function public.admin_payment_volume(p_from date default date_trunc('month', now())::date)
returns table (salon_id uuid, salon_name text, take_rate_pct numeric, account_status text,
               payments int, volume_cents bigint, platform_fee_cents bigint, fee_to_bill_cents bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  return query
  select s.id, s.name, coalesce(l.take_rate_pct, 1.50), a.status,
         count(p.id)::int, coalesce(sum(p.amount_cents), 0)::bigint, coalesce(sum(p.platform_fee_cents), 0)::bigint,
         coalesce(sum(p.platform_fee_cents) filter (where not p.fee_collected), 0)::bigint
    from public.salons s
    left join public.salon_licenses l on l.salon_id = s.id
    left join public.salon_payment_accounts a on a.salon_id = s.id
    left join public.payments p on p.salon_id = s.id and p.gateway = 'mercadopago' and p.gateway_payment_id is not null
          and p.status = 'approved' and p.created_at >= p_from
   group by s.id, s.name, l.take_rate_pct, a.status
   order by coalesce(sum(p.amount_cents), 0) desc, s.name;
end $$;

-- ---------------------------------------------------------------------
-- Funções do servidor (exigem o segredo de pagamentos)
-- ---------------------------------------------------------------------

-- Tokens e taxa do salão
create or replace function public.server_salon_gateway(p_secret text, p_salon uuid)
returns table (access_token text, refresh_token text, expires_at timestamptz, mp_user_id text,
               account_status text, take_rate_pct numeric, salon_name text)
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_payments_secret(p_secret);
  return query
  select m.access_token, m.refresh_token, m.expires_at, m.mp_user_id, a.status, coalesce(l.take_rate_pct, 1.50), s.name
    from public.salons s
    left join public.salon_payment_accounts a on a.salon_id = s.id
    left join private.salon_mp_accounts m on m.salon_id = s.id
    left join public.salon_licenses l on l.salon_id = s.id
   where s.id = p_salon;
end $$;

-- Qual salão é este vendedor do Mercado Pago (aviso de pagamento)
create or replace function public.server_salon_by_mp_user(p_secret text, p_mp_user text)
returns uuid
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_payments_secret(p_secret);
  return (select salon_id from private.salon_mp_accounts where mp_user_id = p_mp_user and access_token is not null limit 1);
end $$;

-- Conta conectada (OAuth) ou tokens renovados: liga os pagamentos
create or replace function public.server_save_mp_tokens(
  p_secret text, p_salon uuid, p_mp_user_id text, p_access_token text, p_refresh_token text,
  p_public_key text, p_expires_at timestamptz, p_holder_name text, p_live_mode boolean
) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_payments_secret(p_secret);
  insert into private.salon_mp_accounts (salon_id, mp_user_id, access_token, refresh_token, public_key, expires_at, connected_at)
  values (p_salon, p_mp_user_id, p_access_token, p_refresh_token, p_public_key, p_expires_at, now())
  on conflict (salon_id) do update
     set mp_user_id = excluded.mp_user_id, access_token = excluded.access_token,
         refresh_token = excluded.refresh_token, public_key = coalesce(excluded.public_key, salon_mp_accounts.public_key),
         expires_at = excluded.expires_at;
  insert into public.salon_payment_accounts (salon_id, account_id, status, holder_name, live_mode)
  values (p_salon, p_mp_user_id, 'active', left(p_holder_name, 120), coalesce(p_live_mode, false))
  on conflict (salon_id) do update
     set account_id = excluded.account_id, status = 'active', status_detail = null,
         holder_name = coalesce(excluded.holder_name, salon_payment_accounts.holder_name),
         live_mode = excluded.live_mode, updated_at = now();
  update public.salons set payments_enabled = true where id = p_salon;
end $$;

-- Renovação falhou (dono tirou a autorização no Mercado Pago)
create or replace function public.server_set_account_status(p_secret text, p_salon uuid, p_status text, p_detail text)
returns void
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_payments_secret(p_secret);
  update public.salon_payment_accounts set status = p_status, status_detail = left(p_detail, 300), updated_at = now()
   where salon_id = p_salon;
  update public.salons set payments_enabled = (p_status = 'active') where id = p_salon;
end $$;

-- Desligar (o dono pausa os pagamentos; os tokens são apagados)
create or replace function public.server_disable_payment_account(p_secret text, p_salon uuid)
returns void
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_payments_secret(p_secret);
  update public.salon_payment_accounts set status = 'disabled', updated_at = now() where salon_id = p_salon;
  update private.salon_mp_accounts set access_token = null, refresh_token = null where salon_id = p_salon;
  update public.salons set payments_enabled = false where id = p_salon;
end $$;

-- Tudo o que o servidor precisa para cobrar um carrinho
create or replace function public.server_checkout(p_secret text, p_id uuid)
returns table (
  id uuid, salon_id uuid, client_id uuid, kind text, status text, description text, amount_cents int,
  membership_id uuid, gateway_payment_id text, gateway_subscription_id text,
  client_name text, client_phone text, client_email text, hold_expires_at timestamptz, appointment_status text,
  salon_timezone text, salon_slug text
)
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_payments_secret(p_secret);
  return query
  select c.id, c.salon_id, c.client_id, c.kind, c.status, c.description, c.amount_cents,
         c.membership_id, c.gateway_payment_id, c.gateway_subscription_id,
         cl.name, cl.phone, u.email::text, a.hold_expires_at, a.status::text, s.timezone, s.slug
    from public.checkouts c
    join public.salons s on s.id = c.salon_id
    left join public.clients cl on cl.id = c.client_id
    left join auth.users u on u.id = coalesce(c.user_id, cl.user_id)
    left join public.appointments a on a.id = c.appointment_id
   where c.id = p_id;
end $$;

-- Cobrança criada no Mercado Pago para o carrinho
create or replace function public.server_checkout_charge(
  p_secret text, p_id uuid, p_billing_type text, p_payment_id text, p_subscription_id text,
  p_invoice_url text, p_pix_payload text, p_pix_qr_image text, p_pix_expires_at timestamptz
) returns void
language plpgsql security definer set search_path = public, private as $$
declare c public.checkouts;
begin
  perform private.check_payments_secret(p_secret);
  update public.checkouts
     set status = 'awaiting_payment', billing_type = p_billing_type,
         gateway_payment_id = coalesce(p_payment_id, gateway_payment_id),
         gateway_subscription_id = coalesce(p_subscription_id, gateway_subscription_id),
         invoice_url = p_invoice_url, pix_payload = p_pix_payload, pix_qr_image = p_pix_qr_image,
         pix_expires_at = p_pix_expires_at, updated_at = now()
   where id = p_id and status in ('open', 'awaiting_payment')
  returning * into c;
  if c.membership_id is not null and p_subscription_id is not null then
    update public.club_memberships set gateway_subscription_id = p_subscription_id, updated_at = now()
     where id = c.membership_id;
  end if;
end $$;

-- Copia um pacote para o cliente (venda paga online; sem checar quem vende)
create or replace function private.grant_package(p_package uuid, p_client uuid, p_price int, p_expires timestamptz, p_note text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pk public.packages;
  v_id uuid;
begin
  select * into pk from public.packages where id = p_package;
  if not found then return null; end if;
  insert into public.client_packages (salon_id, client_id, package_id, name, price_cents, expires_at, notes)
  values (pk.salon_id, p_client, pk.id, pk.name, p_price,
          coalesce(p_expires, case when pk.validity_days is not null then now() + make_interval(days => pk.validity_days) end),
          p_note)
  returning id into v_id;
  insert into public.client_package_items (client_package_id, service_id, quantity)
  select v_id, service_id, quantity from public.package_items where package_id = pk.id;
  return v_id;
end $$;

-- Evento de pagamento (aviso do Mercado Pago ou conferência manual), já
-- traduzido pelo servidor: PAYMENT_RECEIVED, PAYMENT_OVERDUE, PAYMENT_REFUNDED,
-- SUBSCRIPTION_DELETED. Taxa da plataforma: separada pelo MP no sinal e no
-- pacote; no clube fica registrada para cobrar junto com a licença.
create or replace function public.server_payment_event(
  p_secret text,
  p_event text,
  p_payment_id text,
  p_subscription_id text,
  p_external_ref text,
  p_status text,
  p_value_cents int,
  p_net_cents int,
  p_billing_type text,
  p_due date
) returns table (result text, salon_id uuid, payment_id text)
language plpgsql security definer set search_path = public, private as $$
declare
  c public.checkouts;
  m public.club_memberships;
  a public.appointments;
  v_salon uuid;
  v_rate numeric;
  v_kind text;
  v_prev text;
  v_paid boolean := p_event = 'PAYMENT_RECEIVED';
  v_ref uuid;
begin
  perform private.check_payments_secret(p_secret);

  begin v_ref := p_external_ref::uuid; exception when others then v_ref := null; end;
  if v_ref is not null then select * into c from public.checkouts where id = v_ref for update; end if;
  if c.id is null and p_payment_id is not null then
    select * into c from public.checkouts where gateway_payment_id = p_payment_id for update;
  end if;
  if p_subscription_id is not null then
    select * into m from public.club_memberships where gateway_subscription_id = p_subscription_id for update;
  end if;
  if m.id is null and c.membership_id is not null then
    select * into m from public.club_memberships where id = c.membership_id for update;
  end if;
  v_salon := coalesce(c.salon_id, m.salon_id);
  if v_salon is null then
    return query select 'not_found'::text, null::uuid, p_payment_id; return;
  end if;

  -- assinatura cancelada no Mercado Pago
  if p_event in ('SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED') then
    if m.id is not null then
      update public.club_memberships set status = 'cancelled', cancelled_at = coalesce(cancelled_at, now()), updated_at = now()
       where id = m.id;
    end if;
    return query select 'club_cancelled'::text, v_salon, p_payment_id; return;
  end if;
  if p_payment_id is null then
    return query select 'ignored'::text, v_salon, p_payment_id; return;
  end if;

  v_kind := case when m.id is not null then 'club' else coalesce(c.kind, 'deposit') end;
  select coalesce(l.take_rate_pct, 1.50) into v_rate from public.salon_licenses l where l.salon_id = v_salon;
  v_rate := coalesce(v_rate, 1.50);

  select status into v_prev from public.payments where gateway_payment_id = p_payment_id;
  insert into public.payments (salon_id, appointment_id, kind, amount_cents, status, method, gateway, gateway_payment_id,
                               checkout_id, membership_id, net_cents, platform_fee_cents, fee_collected, due_date)
  values (v_salon, c.appointment_id, v_kind, coalesce(p_value_cents, c.amount_cents, 0), coalesce(p_status, p_event),
          p_billing_type, 'mercadopago', p_payment_id, c.id, m.id, p_net_cents,
          round(coalesce(p_value_cents, c.amount_cents, 0) * v_rate / 100.0)::int, (v_kind <> 'club'), p_due)
  on conflict (gateway_payment_id) do update
     set status = excluded.status, amount_cents = excluded.amount_cents, method = coalesce(excluded.method, payments.method),
         net_cents = coalesce(excluded.net_cents, payments.net_cents),
         platform_fee_cents = coalesce(excluded.platform_fee_cents, payments.platform_fee_cents),
         updated_at = now(),
         refunded_at = case when excluded.status in ('refunded', 'charged_back') then coalesce(payments.refunded_at, now()) else payments.refunded_at end;

  -- estorno
  if p_event in ('PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED') then
    if c.id is not null then update public.checkouts set status = 'refunded', updated_at = now() where id = c.id; end if;
    if c.appointment_id is not null then
      update public.appointments set payment_status = 'refunded' where id = c.appointment_id and status = 'cancelled';
    end if;
    return query select 'refunded'::text, v_salon, p_payment_id; return;
  end if;

  -- mensalidade do clube atrasada: bloqueia o agendamento pelo link
  if p_event = 'PAYMENT_OVERDUE' then
    if m.id is not null and m.status in ('active', 'pending') then
      update public.club_memberships set status = case when m.status = 'pending' then 'pending' else 'overdue' end,
             updated_at = now() where id = m.id;
      return query select 'club_overdue'::text, v_salon, p_payment_id; return;
    end if;
    return query select 'ignored'::text, v_salon, p_payment_id; return;
  end if;

  if not v_paid then
    return query select 'ignored'::text, v_salon, p_payment_id; return;
  end if;
  -- já tratado antes (o aviso pode chegar mais de uma vez)
  if v_prev = 'approved' then
    return query select 'already_paid'::text, v_salon, p_payment_id; return;
  end if;

  -- Clube: libera o saldo do mês e reativa
  if m.id is not null then
    update public.club_memberships
       set status = 'active', started_at = coalesce(started_at, now()),
           next_due = (coalesce(p_due, current_date) + interval '1 month')::date, updated_at = now()
     where id = m.id;
    perform private.grant_package(m.package_id, m.client_id, coalesce(p_value_cents, m.price_cents),
            ((coalesce(p_due, current_date) + interval '1 month')::date + 5)::timestamptz,
            'Clube de assinatura · mensalidade ' || to_char(coalesce(p_due, current_date), 'MM/YYYY'));
    update public.checkouts set status = 'paid', paid_at = now(), updated_at = now()
     where membership_id = m.id and status in ('open', 'awaiting_payment');
    return query select 'club_paid'::text, v_salon, p_payment_id; return;
  end if;

  if c.id is null then
    return query select 'ignored'::text, v_salon, p_payment_id; return;
  end if;
  update public.checkouts set status = 'paid', paid_at = now(), updated_at = now() where id = c.id;

  -- Pacote comprado online
  if c.kind = 'package' then
    perform private.grant_package(c.package_id, c.client_id, c.amount_cents, null, 'Pago pelo app');
    return query select 'package_paid'::text, v_salon, p_payment_id; return;
  end if;

  -- Sinal do agendamento
  select * into a from public.appointments where id = c.appointment_id for update;
  if not found then return query select 'late_refund'::text, v_salon, p_payment_id; return; end if;
  if a.status = 'confirmed' and a.payment_status = 'pending' then
    update public.appointments set payment_status = 'paid', hold_expires_at = null where id = a.id;
    return query select 'deposit_paid'::text, v_salon, p_payment_id; return;
  end if;
  if a.status = 'confirmed' and a.payment_status = 'paid' then
    return query select 'already_paid'::text, v_salon, p_payment_id; return;
  end if;
  -- pagou depois que a reserva venceu: tenta segurar o horário de novo
  if a.status = 'cancelled' and a.payment_status = 'expired' and a.starts_at > now() then
    begin
      update public.appointments
         set status = 'confirmed', cancelled_at = null, cancel_reason = null,
             payment_status = 'paid', hold_expires_at = null
       where id = a.id;
      update public.checkouts set status = 'paid', updated_at = now() where id = c.id;
      return query select 'deposit_paid'::text, v_salon, p_payment_id; return;
    exception when exclusion_violation then
      null;
    end;
  end if;
  return query select 'late_refund'::text, v_salon, p_payment_id;
end $$;

-- Sinal para devolver (cliente desmarcou dentro do prazo)
create or replace function public.server_refund_target(p_secret text, p_token uuid)
returns table (salon_id uuid, gateway_payment_id text, amount_cents int, eligible boolean)
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_payments_secret(p_secret);
  return query
  select a.salon_id, p.gateway_payment_id, p.amount_cents,
         (a.cancelled_at is not null and a.starts_at - a.cancelled_at >= make_interval(hours => s.deposit_refund_hours))
    from public.appointments a
    join public.salons s on s.id = a.salon_id
    join public.payments p on p.appointment_id = a.id and p.gateway_payment_id is not null
                          and p.status = 'approved' and p.refunded_at is null
   where a.manage_token = p_token and a.status = 'cancelled' and a.payment_status = 'paid';
end $$;

create or replace function public.server_mark_gateway_refund(p_secret text, p_payment_id text, p_refunded boolean)
returns void
language plpgsql security definer set search_path = public, private as $$
declare v_appt uuid;
begin
  perform private.check_payments_secret(p_secret);
  select appointment_id into v_appt from public.payments where gateway_payment_id = p_payment_id;
  if p_refunded then
    update public.payments set status = 'refunded', refunded_at = now(), updated_at = now()
     where gateway_payment_id = p_payment_id;
    update public.checkouts set status = 'refunded', updated_at = now() where gateway_payment_id = p_payment_id;
  end if;
  update public.appointments set payment_status = case when p_refunded then 'refunded' else 'kept' end
   where id = v_appt and status = 'cancelled';
end $$;

-- Clube cancelado (pelo cliente ou pelo dono)
create or replace function public.server_membership(p_secret text, p_id uuid)
returns table (salon_id uuid, user_id uuid, client_user uuid, status text, gateway_subscription_id text)
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_payments_secret(p_secret);
  return query
  select m.salon_id, m.user_id, cl.user_id, m.status, m.gateway_subscription_id
    from public.club_memberships m join public.clients cl on cl.id = m.client_id
   where m.id = p_id;
end $$;

create or replace function public.server_membership_cancelled(p_secret text, p_id uuid)
returns void
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_payments_secret(p_secret);
  update public.club_memberships set status = 'cancelled', cancelled_at = now(), updated_at = now() where id = p_id;
  update public.checkouts set status = 'cancelled', updated_at = now()
   where membership_id = p_id and status in ('open', 'awaiting_payment');
end $$;

-- ---------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------
revoke all on function private.check_payments_secret(text) from public;
revoke all on function private.client_for_user(uuid) from public;
revoke all on function private.grant_package(uuid, uuid, int, timestamptz, text) from public;
revoke all on function private.checkout_follow_appointment() from public;
revoke all on function private.checkout_follow_reschedule() from public;

grant execute on function public.deposit_for(uuid, uuid, timestamptz, int) to anon, authenticated;
grant execute on function public.deposit_checkout_by_token(uuid) to anon, authenticated;
grant execute on function public.checkout_view(uuid) to anon, authenticated;

revoke execute on function public.start_package_checkout(uuid) from public, anon;
revoke execute on function public.cancel_my_checkout(uuid) from public, anon;
revoke execute on function public.my_checkouts() from public, anon;
revoke execute on function public.my_club_memberships() from public, anon;
revoke execute on function public.mark_checkout_recovery(uuid) from public, anon;
revoke execute on function public.admin_set_take_rate(uuid, numeric) from public, anon;
revoke execute on function public.admin_payment_volume(date) from public, anon;
grant execute on function public.start_package_checkout(uuid) to authenticated;
grant execute on function public.cancel_my_checkout(uuid) to authenticated;
grant execute on function public.my_checkouts() to authenticated;
grant execute on function public.my_club_memberships() to authenticated;
grant execute on function public.mark_checkout_recovery(uuid) to authenticated;
grant execute on function public.admin_set_take_rate(uuid, numeric) to authenticated;
grant execute on function public.admin_payment_volume(date) to authenticated;

-- as funções server_* só funcionam com o segredo do servidor
grant execute on function public.server_salon_gateway(text, uuid) to anon, authenticated;
grant execute on function public.server_salon_by_mp_user(text, text) to anon, authenticated;
grant execute on function public.server_save_mp_tokens(text, uuid, text, text, text, text, timestamptz, text, boolean) to anon, authenticated;
grant execute on function public.server_set_account_status(text, uuid, text, text) to anon, authenticated;
grant execute on function public.server_disable_payment_account(text, uuid) to anon, authenticated;
grant execute on function public.server_checkout(text, uuid) to anon, authenticated;
grant execute on function public.server_checkout_charge(text, uuid, text, text, text, text, text, text, timestamptz) to anon, authenticated;
grant execute on function public.server_payment_event(text, text, text, text, text, text, int, int, text, date) to anon, authenticated;
grant execute on function public.server_refund_target(text, uuid) to anon, authenticated;
grant execute on function public.server_mark_gateway_refund(text, text, boolean) to anon, authenticated;
grant execute on function public.server_membership(text, uuid) to anon, authenticated;
grant execute on function public.server_membership_cancelled(text, uuid) to anon, authenticated;
