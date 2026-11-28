-- Administrador da plataforma: licenças por salão, registro de falhas e visão de todos os cadastros.
-- Só cria coisas novas. O dono do salão consegue ler apenas a licença do próprio salão.

-- ---------------------------------------------------------------------
-- Licenças
-- ---------------------------------------------------------------------
create table if not exists public.salon_licenses (
  salon_id uuid primary key references public.salons(id) on delete cascade,
  price_cents int check (price_cents is null or price_cents >= 0),
  cycle text not null default 'mensal' check (cycle in ('mensal', 'trimestral', 'semestral', 'anual')),
  next_due date,
  status text not null default 'teste' check (status in ('teste', 'ativa', 'suspensa', 'cancelada')),
  notes text check (notes is null or length(notes) <= 500),
  updated_at timestamptz not null default now()
);
alter table public.salon_licenses enable row level security;
create policy "admin ve licencas" on public.salon_licenses for select to authenticated
  using (public.is_platform_admin() or public.is_salon_owner(salon_id));
create policy "admin cria licencas" on public.salon_licenses for insert to authenticated
  with check (public.is_platform_admin());
create policy "admin altera licencas" on public.salon_licenses for update to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create table if not exists public.license_payments (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  amount_cents int not null check (amount_cents >= 0),
  paid_on date not null default current_date,
  method text check (method is null or length(method) <= 40),
  notes text check (notes is null or length(notes) <= 300),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists license_payments_salon on public.license_payments (salon_id, paid_on desc);
alter table public.license_payments enable row level security;
create policy "admin ve pagamentos" on public.license_payments for select to authenticated
  using (public.is_platform_admin());
create policy "admin apaga pagamentos" on public.license_payments for delete to authenticated
  using (public.is_platform_admin());

-- Todo salão novo ganha uma licença de teste de 30 dias.
create or replace function public.create_salon_license() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.salon_licenses (salon_id, next_due) values (new.id, current_date + 30)
  on conflict (salon_id) do nothing;
  return new;
end $$;
drop trigger if exists salon_license_on_create on public.salons;
create trigger salon_license_on_create after insert on public.salons
  for each row execute function public.create_salon_license();

insert into public.salon_licenses (salon_id, next_due)
select id, current_date + 30 from public.salons
on conflict (salon_id) do nothing;

-- Registrar um pagamento: grava o recebimento, empurra o vencimento um ciclo e deixa a licença ativa.
create or replace function public.admin_register_payment(
  p_salon uuid, p_amount_cents int, p_paid_on date default current_date, p_method text default null, p_notes text default null
) returns date language plpgsql security definer set search_path = public as $$
declare
  l public.salon_licenses;
  v_base date;
  v_next date;
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  if coalesce(p_amount_cents, -1) < 0 then raise exception 'Valor inválido.'; end if;
  insert into public.salon_licenses (salon_id) values (p_salon) on conflict (salon_id) do nothing;
  select * into l from public.salon_licenses where salon_id = p_salon for update;
  if not found then raise exception 'Salão não encontrado.'; end if;
  v_base := coalesce(l.next_due, coalesce(p_paid_on, current_date));
  v_next := (v_base + case l.cycle
    when 'trimestral' then interval '3 months'
    when 'semestral' then interval '6 months'
    when 'anual' then interval '1 year'
    else interval '1 month' end)::date;
  insert into public.license_payments (salon_id, amount_cents, paid_on, method, notes)
  values (p_salon, p_amount_cents, coalesce(p_paid_on, current_date), nullif(trim(p_method), ''), nullif(trim(p_notes), ''));
  update public.salon_licenses set next_due = v_next, status = 'ativa', updated_at = now() where salon_id = p_salon;
  return v_next;
end $$;
revoke execute on function public.admin_register_payment(uuid, int, date, text, text) from public, anon;
grant execute on function public.admin_register_payment(uuid, int, date, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Registro de falhas (para o suporte)
-- ---------------------------------------------------------------------
create table if not exists public.app_errors (
  id bigint generated always as identity primary key,
  source text not null check (source in ('servidor', 'navegador')),
  message text not null,
  path text,
  digest text,
  details jsonb not null default '{}'::jsonb,
  user_id uuid,
  occurrences int not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists app_errors_last_seen on public.app_errors (last_seen desc);
alter table public.app_errors enable row level security;
create policy "admin ve falhas" on public.app_errors for select to authenticated using (public.is_platform_admin());
create policy "admin marca falhas" on public.app_errors for update to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- Qualquer tela pode avisar uma falha. A mesma falha (mesma mensagem e página) só soma a contagem.
create or replace function public.log_app_error(
  p_source text, p_message text, p_path text default null, p_digest text default null, p_details jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_msg text := left(coalesce(nullif(trim(p_message), ''), 'Erro sem mensagem'), 500);
  v_path text := left(p_path, 300);
  v_id bigint;
begin
  if p_source not in ('servidor', 'navegador') then return; end if;
  -- trava contra enxurrada: no máximo 120 registros novos por minuto
  if (select count(*) from public.app_errors where first_seen > now() - interval '1 minute') >= 120 then return; end if;
  select id into v_id from public.app_errors
   where message = v_msg and path is not distinct from v_path and source = p_source and resolved_at is null
   order by last_seen desc limit 1;
  if v_id is not null then
    update public.app_errors set occurrences = occurrences + 1, last_seen = now(),
      user_id = coalesce(auth.uid(), user_id) where id = v_id;
  else
    insert into public.app_errors (source, message, path, digest, details, user_id)
    values (p_source, v_msg, v_path, left(p_digest, 100),
      case when pg_column_size(coalesce(p_details, '{}'::jsonb)) > 4000 then '{}'::jsonb else coalesce(p_details, '{}'::jsonb) end,
      auth.uid());
  end if;
end $$;
revoke execute on function public.log_app_error(text, text, text, text, jsonb) from public;
grant execute on function public.log_app_error(text, text, text, text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Visão de todos os cadastros e vínculos (só administrador)
-- ---------------------------------------------------------------------
create or replace function public.admin_users()
returns table (
  id uuid, email text, name text, created_at timestamptz, last_sign_in_at timestamptz, confirmed boolean,
  is_admin boolean, memberships jsonb, client_of jsonb, favorites jsonb, requests jsonb
) language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  return query
  select u.id, u.email::text, coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
    u.created_at, u.last_sign_in_at, u.email_confirmed_at is not null,
    exists (select 1 from public.platform_admins a where a.user_id = u.id),
    coalesce((select jsonb_agg(jsonb_build_object('salon', s.name, 'slug', s.slug, 'role', m.role,
        'permissions', m.permissions, 'professional', p.name) order by m.created_at)
      from public.salon_members m join public.salons s on s.id = m.salon_id
      left join public.professionals p on p.id = m.professional_id where m.user_id = u.id), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('salon', s.name, 'slug', s.slug, 'name', c.name, 'phone', c.phone))
      from public.clients c join public.salons s on s.id = c.salon_id where c.user_id = u.id), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('salon', s.name, 'slug', s.slug))
      from public.client_favorite_salons f join public.salons s on s.id = f.salon_id where f.user_id = u.id), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('salon', s.name, 'status', r.status, 'created_at', r.created_at) order by r.created_at desc)
      from public.salon_join_requests r join public.salons s on s.id = r.salon_id where r.user_id = u.id), '[]'::jsonb)
  from auth.users u
  order by u.created_at desc;
end $$;
revoke execute on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;

create or replace function public.admin_salons()
returns table (
  id uuid, name text, slug text, whatsapp text, created_at timestamptz,
  owners jsonb, team jsonb, clients_count bigint, appts_30d bigint, last_appt timestamptz,
  price_cents int, cycle text, next_due date, status text, notes text, last_payment date
) language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  return query
  select s.id, s.name, s.slug, s.whatsapp, s.created_at,
    coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(u.raw_user_meta_data->>'full_name', u.email), 'email', u.email))
      from public.salon_members m join auth.users u on u.id = m.user_id
      where m.salon_id = s.id and m.role = 'owner'), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'active', p.active,
        'email', (select u.email from public.salon_members m join auth.users u on u.id = m.user_id
                  where m.salon_id = s.id and m.professional_id = p.id limit 1),
        'permissions', (select m.permissions from public.salon_members m
                        where m.salon_id = s.id and m.professional_id = p.id limit 1)) order by p.name)
      from public.professionals p where p.salon_id = s.id), '[]'::jsonb),
    (select count(*) from public.clients c where c.salon_id = s.id),
    (select count(*) from public.appointments a where a.salon_id = s.id and a.starts_at > now() - interval '30 days'),
    (select max(a.starts_at) from public.appointments a where a.salon_id = s.id),
    l.price_cents, l.cycle, l.next_due, l.status, l.notes,
    (select max(lp.paid_on) from public.license_payments lp where lp.salon_id = s.id)
  from public.salons s
  left join public.salon_licenses l on l.salon_id = s.id
  order by s.name;
end $$;
revoke execute on function public.admin_salons() from public, anon;
grant execute on function public.admin_salons() to authenticated;
