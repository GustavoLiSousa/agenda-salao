-- =====================================================================
-- Planos de venda, implantação e marca própria
--
-- 1. Três planos (Essencial, Profissional e Premium) que o administrador
--    da plataforma oferece aos salões. Cada plano tem preço mensal, preço
--    anual, taxa de implantação, limite de profissionais e a lista de
--    recursos liberados. O administrador edita tudo pela tela /admin/planos.
-- 2. A licença de cada salão passa a dizer em qual plano ele está, quanto
--    foi cobrado de implantação (ou se foi isenta) e recursos extras
--    liberados à parte.
-- 3. Marca própria: cores do salão, esconder a marca do sistema e endereço
--    próprio (ex.: agendar.nomedosalao.com.br).
--
-- Regras de liberação:
--   * Salão em teste: tudo liberado (o dono experimenta o Premium).
--   * Salão sem plano escolhido ainda: tudo liberado (nada muda para quem
--     já usa o sistema até o administrador escolher o plano).
--   * Salão com plano: só os recursos do plano + os extras.
--
-- Só cria coisas novas e pode rodar mais de uma vez sem problema.
-- =====================================================================

-- "planos" passa a ser endereço do site (a página de preços)
do $$
begin
  if not exists (select 1 from public.salons where slug in ('planos', 'suporte')) then
    alter table public.salons drop constraint if exists salons_slug_not_reserved;
    alter table public.salons add constraint salons_slug_not_reserved
      check (slug not in ('entrar', 'sair', 'painel', 'auth', 'api', 'admin', 'app', 'minha-conta', 'suporte', 'planos'));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Planos
-- ---------------------------------------------------------------------
create table if not exists public.plans (
  key text primary key check (key ~ '^[a-z0-9_]{2,30}$'),
  name text not null check (length(name) between 2 and 40),
  tagline text check (tagline is null or length(tagline) <= 160),
  price_month_cents int not null check (price_month_cents >= 0),
  price_year_cents int check (price_year_cents is null or price_year_cents >= 0),
  setup_fee_cents int not null default 0 check (setup_fee_cents >= 0),
  setup_includes text check (setup_includes is null or length(setup_includes) <= 600),
  max_professionals int check (max_professionals is null or max_professionals > 0),
  features text[] not null default '{}',
  highlight boolean not null default false,
  active boolean not null default true,
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.plans enable row level security;
drop policy if exists "todos veem planos" on public.plans;
create policy "todos veem planos" on public.plans for select to anon, authenticated
  using (active or public.is_platform_admin());
drop policy if exists "admin cria planos" on public.plans;
create policy "admin cria planos" on public.plans for insert to authenticated
  with check (public.is_platform_admin());
drop policy if exists "admin altera planos" on public.plans;
create policy "admin altera planos" on public.plans for update to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- Valores iniciais (o administrador muda depois na tela de planos).
insert into public.plans (key, name, tagline, price_month_cents, price_year_cents, setup_fee_cents, setup_includes,
  max_professionals, features, highlight, sort_order)
values
  ('essencial', 'Essencial', 'Para quem trabalha sozinho ou em dupla e quer largar o caderninho.',
   5990, 59900, 29700,
   'Cadastro de serviços, preços e horários da equipe, logo e capa, link do salão pronto para o Instagram e WhatsApp e 1 treinamento online.',
   2,
   array['agenda', 'app_instalavel', 'lembretes', 'clientes', 'fidelidade', 'avaliacoes', 'arte_horarios',
         'preparo_previo', 'suporte_chamados'],
   false, 1),
  ('profissional', 'Profissional', 'Para o salão com equipe que quer controlar comissões, estoque e acabar com as faltas.',
   12990, 129900, 49700,
   'Tudo do Essencial + importação da lista de clientes (planilha ou outro sistema), cadastro das comissões e do estoque, configuração das mensagens automáticas e 2 treinamentos online (dono e equipe).',
   8,
   array['agenda', 'app_instalavel', 'lembretes', 'clientes', 'fidelidade', 'avaliacoes', 'arte_horarios',
         'preparo_previo', 'suporte_chamados',
         'confirmacao_ativa', 'lista_espera', 'comissoes', 'relatorios', 'estoque', 'pacotes', 'sinal_pix',
         'campanhas_retorno', 'nps', 'preferencias_cliente', 'multi_servicos', 'auditoria'],
   true, 2),
  ('premium', 'Premium', 'Para a marca que quer encantar: app com a sua cara, clube de assinatura e atendimento no WhatsApp.',
   24990, 249900, 99700,
   'Tudo do Profissional + marca própria (cores, artes e endereço agendar.seusalao.com.br), configuração do clube de assinatura e da conta de recebimento, ligação do atendente de WhatsApp e acompanhamento nos primeiros 30 dias.',
   null,
   array['agenda', 'app_instalavel', 'lembretes', 'clientes', 'fidelidade', 'avaliacoes', 'arte_horarios',
         'preparo_previo', 'suporte_chamados',
         'confirmacao_ativa', 'lista_espera', 'comissoes', 'relatorios', 'estoque', 'pacotes', 'sinal_pix',
         'campanhas_retorno', 'nps', 'preferencias_cliente', 'multi_servicos', 'auditoria',
         'clube_assinatura', 'carrinho_abandonado', 'marca_propria', 'dominio_proprio', 'agente_whatsapp',
         'suporte_prioritario'],
   false, 3)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- Plano e implantação na licença do salão
-- ---------------------------------------------------------------------
alter table public.salon_licenses add column if not exists plan_key text references public.plans(key) on update cascade;
alter table public.salon_licenses add column if not exists extra_features text[] not null default '{}';
alter table public.salon_licenses add column if not exists setup_fee_cents int;
alter table public.salon_licenses add column if not exists setup_waived boolean not null default false;
alter table public.salon_licenses add column if not exists setup_paid_on date;
alter table public.salon_licenses drop constraint if exists salon_licenses_setup_fee_valid;
alter table public.salon_licenses add constraint salon_licenses_setup_fee_valid
  check (setup_fee_cents is null or setup_fee_cents >= 0);

-- Recursos liberados para o salão. Nulo = tudo liberado (teste ou sem plano).
create or replace function public.salon_features(p_salon uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case
    when l.salon_id is null or l.plan_key is null or l.status = 'teste' then null
    else coalesce(p.features, '{}') || coalesce(l.extra_features, '{}')
  end
  from (select p_salon as id) x
  left join public.salon_licenses l on l.salon_id = x.id
  left join public.plans p on p.key = l.plan_key;
$$;

create or replace function public.salon_has_feature(p_salon uuid, p_feature text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_feature = any(f), true) from (select public.salon_features(p_salon) as f) x;
$$;

-- Plano do salão para mostrar no painel (o dono e a equipe veem; outras pessoas não).
create or replace function public.salon_plan(p_salon uuid)
returns table (plan_key text, plan_name text, status text, next_due date, all_access boolean,
               features text[], max_professionals int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_platform_admin()
          or exists (select 1 from public.salon_members m where m.salon_id = p_salon and m.user_id = auth.uid())) then
    return;
  end if;
  return query
  select l.plan_key, p.name, l.status, l.next_due,
    (l.plan_key is null or l.status = 'teste'),
    coalesce(p.features, '{}') || coalesce(l.extra_features, '{}'),
    case when l.plan_key is null or l.status = 'teste' then null else p.max_professionals end
  from (select p_salon as id) x
  left join public.salon_licenses l on l.salon_id = x.id
  left join public.plans p on p.key = l.plan_key;
end $$;

revoke execute on function public.salon_features(uuid) from public, anon;
revoke execute on function public.salon_has_feature(uuid, text) from public, anon;
revoke execute on function public.salon_plan(uuid) from public, anon;
grant execute on function public.salon_features(uuid) to authenticated;
grant execute on function public.salon_has_feature(uuid, text) to authenticated;
grant execute on function public.salon_plan(uuid) to authenticated;

-- Limite de profissionais ativos do plano (vale para cadastrar ou reativar).
create or replace function public.professionals_plan_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_max int;
  v_count int;
begin
  if not new.active then return new; end if;
  if tg_op = 'UPDATE' and old.active then return new; end if;
  select max_professionals into v_max from public.salon_plan_limit(new.salon_id);
  if v_max is null then return new; end if;
  select count(*) into v_count from public.professionals
   where salon_id = new.salon_id and active and id <> new.id;
  if v_count >= v_max then
    raise exception 'O seu plano permite até % profissionais ativos. Para cadastrar mais, fale com o suporte e mude de plano.', v_max;
  end if;
  return new;
end $$;

create or replace function public.salon_plan_limit(p_salon uuid) returns table (max_professionals int)
language sql stable security definer set search_path = public as $$
  select case when l.plan_key is null or l.status = 'teste' then null else p.max_professionals end
  from public.salon_licenses l left join public.plans p on p.key = l.plan_key
  where l.salon_id = p_salon;
$$;
revoke execute on function public.salon_plan_limit(uuid) from public, anon, authenticated;

drop trigger if exists professionals_plan_limit on public.professionals;
create trigger professionals_plan_limit before insert or update of active on public.professionals
  for each row execute function public.professionals_plan_limit();

-- ---------------------------------------------------------------------
-- Marca própria
-- ---------------------------------------------------------------------
alter table public.salons add column if not exists brand_color text;
alter table public.salons add column if not exists brand_color_2 text;
alter table public.salons add column if not exists hide_platform_brand boolean not null default false;
alter table public.salons add column if not exists welcome_text text;
alter table public.salons add column if not exists custom_domain text;
alter table public.salons add column if not exists custom_domain_status text;

alter table public.salons drop constraint if exists salons_brand_valid;
alter table public.salons add constraint salons_brand_valid check (
  (brand_color is null or brand_color ~ '^#[0-9a-f]{6}$')
  and (brand_color_2 is null or brand_color_2 ~ '^#[0-9a-f]{6}$')
  and (welcome_text is null or length(welcome_text) <= 200)
  and (custom_domain is null or (custom_domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$' and length(custom_domain) <= 120))
  and (custom_domain_status is null or custom_domain_status in ('pendente', 'ativo'))
);
create unique index if not exists salons_custom_domain_unique on public.salons (custom_domain) where custom_domain is not null;

-- O dono só mexe na marca se o plano tiver "marca_propria" e no endereço se tiver
-- "dominio_proprio". Endereço novo sempre volta para "pendente": quem ativa é o
-- administrador, depois de ligar o endereço na hospedagem.
create or replace function public.salons_brand_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_platform_admin() then
    if new.custom_domain is distinct from old.custom_domain and new.custom_domain_status is not distinct from old.custom_domain_status then
      new.custom_domain_status := case when new.custom_domain is null then null else 'pendente' end;
    end if;
    return new;
  end if;
  if (new.brand_color is distinct from old.brand_color
      or new.brand_color_2 is distinct from old.brand_color_2
      or new.hide_platform_brand is distinct from old.hide_platform_brand
      or new.welcome_text is distinct from old.welcome_text)
     and not public.salon_has_feature(new.id, 'marca_propria') then
    raise exception 'Cores e marca própria fazem parte do plano Premium. Fale com o suporte para mudar de plano.';
  end if;
  if new.custom_domain is distinct from old.custom_domain then
    if new.custom_domain is not null and not public.salon_has_feature(new.id, 'dominio_proprio') then
      raise exception 'Endereço próprio faz parte do plano Premium. Fale com o suporte para mudar de plano.';
    end if;
    new.custom_domain_status := case when new.custom_domain is null then null else 'pendente' end;
  else
    new.custom_domain_status := old.custom_domain_status;
  end if;
  return new;
end $$;
drop trigger if exists salons_brand_guard on public.salons;
create trigger salons_brand_guard before update on public.salons
  for each row execute function public.salons_brand_guard();

-- Marca do salão para as telas do cliente. Se o plano não tiver mais a marca
-- própria (ex.: voltou para um plano menor), as cores salvas deixam de valer.
create or replace function public.salon_brand(p_slug text)
returns table (brand_color text, brand_color_2 text, hide_platform_brand boolean, welcome_text text)
language sql stable security definer set search_path = public as $$
  select s.brand_color, s.brand_color_2, s.hide_platform_brand, s.welcome_text
  from public.salons s
  where s.slug = p_slug and public.salon_has_feature(s.id, 'marca_propria');
$$;
revoke execute on function public.salon_brand(text) from public;
grant execute on function public.salon_brand(text) to anon, authenticated;

-- O site descobre qual salão abrir pelo endereço (só endereços já ativados).
create or replace function public.salon_slug_by_domain(p_host text) returns text
language sql stable security definer set search_path = public as $$
  select slug from public.salons
   where custom_domain = lower(split_part(coalesce(p_host, ''), ':', 1)) and custom_domain_status = 'ativo'
     and public.salon_has_feature(id, 'dominio_proprio')
   limit 1;
$$;
revoke execute on function public.salon_slug_by_domain(text) from public;
grant execute on function public.salon_slug_by_domain(text) to anon, authenticated;

-- Administrador ativa ou volta para pendente o endereço próprio.
create or replace function public.admin_set_domain_status(p_salon uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  if p_status is not null and p_status not in ('pendente', 'ativo') then raise exception 'Situação inválida.'; end if;
  update public.salons set custom_domain_status = case when custom_domain is null then null else p_status end
   where id = p_salon;
end $$;
revoke execute on function public.admin_set_domain_status(uuid, text) from public, anon;
grant execute on function public.admin_set_domain_status(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Lista de salões do administrador, agora com plano, implantação e endereço
-- ---------------------------------------------------------------------
drop function if exists public.admin_salons();
create function public.admin_salons()
returns table (
  id uuid, name text, slug text, whatsapp text, created_at timestamptz,
  owners jsonb, team jsonb, clients_count bigint, appts_30d bigint, last_appt timestamptz,
  price_cents int, cycle text, next_due date, status text, notes text, last_payment date,
  plan_key text, extra_features text[], setup_fee_cents int, setup_waived boolean, setup_paid_on date,
  custom_domain text, custom_domain_status text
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
    (select max(lp.paid_on) from public.license_payments lp where lp.salon_id = s.id),
    l.plan_key, coalesce(l.extra_features, '{}'), l.setup_fee_cents, coalesce(l.setup_waived, false), l.setup_paid_on,
    s.custom_domain, s.custom_domain_status
  from public.salons s
  left join public.salon_licenses l on l.salon_id = s.id
  order by s.name;
end $$;
revoke execute on function public.admin_salons() from public, anon;
grant execute on function public.admin_salons() to authenticated;
