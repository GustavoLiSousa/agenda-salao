-- =====================================================================
-- ADM: editar/apagar usuários com dados sensíveis protegidos e registro
-- de quem viu ou mudou o quê (boa prática da LGPD), e números gerais da
-- plataforma para a aba Relatório.
-- =====================================================================

create table if not exists private.admin_audit (
  id          bigserial primary key,
  admin_id    uuid,
  admin_email text,
  action      text not null,
  target_id   uuid,
  target_label text,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists admin_audit_target_idx on private.admin_audit (target_id, created_at desc);

create or replace function private.admin_log(p_action text, p_target uuid, p_label text, p_details jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public, auth, private as $$
  insert into private.admin_audit (admin_id, admin_email, action, target_id, target_label, details)
  select auth.uid(), (select email::text from auth.users where id = auth.uid()), p_action, p_target, p_label, coalesce(p_details, '{}'::jsonb)
$$;

-- Dados completos de um usuário. Cada consulta fica registrada.
create or replace function public.admin_user_private(p_user uuid)
returns table (email text, phone text, client_phones jsonb)
language plpgsql security definer set search_path = public, auth, private as $$
declare
  u auth.users;
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  select * into u from auth.users where id = p_user;
  if not found then raise exception 'Usuário não encontrado.'; end if;
  perform private.admin_log('ver_dados', p_user, u.email::text);
  return query
    select u.email::text, coalesce(u.raw_user_meta_data->>'phone', u.phone::text),
           coalesce((select jsonb_agg(jsonb_build_object('salon', s.name, 'phone', c.phone))
                       from public.clients c join public.salons s on s.id = c.salon_id
                      where c.user_id = p_user), '[]'::jsonb);
end $$;

-- Ajusta nome, telefone e e-mail. Campo vazio = não muda.
create or replace function public.admin_update_user(p_user uuid, p_name text, p_phone text, p_email text)
returns void
language plpgsql security definer set search_path = public, auth, private as $$
declare
  u auth.users;
  v_name  text := nullif(trim(coalesce(p_name, '')), '');
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '');
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_changed text[] := '{}';
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  select * into u from auth.users where id = p_user for update;
  if not found then raise exception 'Usuário não encontrado.'; end if;
  if v_name is not null and char_length(v_name) > 120 then raise exception 'Nome muito longo.'; end if;
  if v_phone is not null and v_phone !~ '^[0-9]{10,13}$' then raise exception 'Telefone inválido. Use DDD e número.'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'E-mail inválido.'; end if;
  if v_email is not null and v_email <> lower(u.email)
     and exists (select 1 from auth.users x where lower(x.email) = v_email and x.id <> p_user) then
    raise exception 'Já existe outra conta com esse e-mail.';
  end if;

  if v_name is not null then
    update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
           || jsonb_build_object('full_name', v_name, 'name', v_name)
     where id = p_user;
    v_changed := array_append(v_changed, 'nome');
  end if;
  if v_phone is not null then
    update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('phone', v_phone)
     where id = p_user;
    v_changed := array_append(v_changed, 'telefone');
  end if;
  if v_email is not null and v_email <> lower(u.email) then
    update auth.users set email = v_email, email_confirmed_at = coalesce(email_confirmed_at, now()),
           raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('email', v_email)
     where id = p_user;
    update auth.identities set identity_data = identity_data || jsonb_build_object('email', v_email)
     where user_id = p_user and provider = 'email';
    v_changed := array_append(v_changed, 'e-mail');
  end if;
  if array_length(v_changed, 1) is null then raise exception 'Nada para mudar: preencha ao menos um campo.'; end if;
  perform private.admin_log('editar', p_user, u.email::text, jsonb_build_object('campos', v_changed));
end $$;

-- Apaga a conta. Os cadastros nos salões ficam (são do salão), só perdem o vínculo com a conta.
create or replace function public.admin_delete_user(p_user uuid, p_confirm text)
returns void
language plpgsql security definer set search_path = public, auth, private as $$
declare
  u auth.users;
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  if upper(trim(coalesce(p_confirm, ''))) <> 'APAGAR' then raise exception 'Digite APAGAR para confirmar.'; end if;
  if p_user = auth.uid() then raise exception 'Você não pode apagar a própria conta por aqui.'; end if;
  select * into u from auth.users where id = p_user;
  if not found then raise exception 'Usuário não encontrado.'; end if;
  if exists (select 1 from public.platform_admins a where a.user_id = p_user) then
    raise exception 'Essa conta é administradora da plataforma. Tire o acesso de ADM antes.';
  end if;
  if exists (select 1 from public.salon_members m where m.user_id = p_user and m.role = 'owner') then
    raise exception 'Essa conta é dona de um salão. Passe o salão para outro dono antes de apagar.';
  end if;
  perform private.admin_log('apagar', p_user, u.email::text,
    jsonb_build_object('nome', coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name')));
  delete from auth.users where id = p_user;
end $$;

create or replace function public.admin_user_audit(p_user uuid)
returns table (action text, admin_email text, details jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = public, private as $$
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  return query select a.action, a.admin_email, a.details, a.created_at
                 from private.admin_audit a where a.target_id = p_user
                order by a.created_at desc limit 30;
end $$;

-- Números gerais para a aba Relatório
create or replace function public.admin_insights()
returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare
  v jsonb;
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  select jsonb_build_object(
    'salons_by_month', coalesce((
      select jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'),
               'salons', (select count(*) from salons s where date_trunc('month', s.created_at) = m),
               'users',  (select count(*) from auth.users u where date_trunc('month', u.created_at) = m),
               'appts',  (select count(*) from appointments a where date_trunc('month', a.starts_at) = m
                            and a.status not in ('cancelled', 'no_show'))) order by m)
        from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') m
    ), '[]'::jsonb),
    'by_plan', coalesce((
      select jsonb_agg(jsonb_build_object('plan', coalesce(p.name, 'Sem plano'), 'n', x.n) order by x.n desc)
        from (select l.plan_key, count(*) n from salons s left join salon_licenses l on l.salon_id = s.id group by l.plan_key) x
        left join plans p on p.key = x.plan_key
    ), '[]'::jsonb),
    'by_status', coalesce((
      select jsonb_object_agg(coalesce(st, 'teste'), n)
        from (select l.status st, count(*) n from salons s left join salon_licenses l on l.salon_id = s.id group by l.status) x
    ), '{}'::jsonb),
    'top_salons', coalesce((
      select jsonb_agg(t order by (t->>'appts')::int desc) from (
        select jsonb_build_object('name', s.name, 'slug', s.slug,
                 'appts', count(a.id),
                 'revenue', coalesce(sum(a.price_cents) filter (where a.status = 'completed'), 0),
                 'clients', (select count(*) from clients c where c.salon_id = s.id)) t
          from salons s
          left join appointments a on a.salon_id = s.id and a.starts_at >= now() - interval '30 days'
               and a.status <> 'cancelled'
         group by s.id order by count(a.id) desc limit 10) z
    ), '[]'::jsonb),
    'quiet_salons', coalesce((
      select jsonb_agg(jsonb_build_object('name', s.name, 'slug', s.slug, 'id', s.id,
               'last', (select max(a.created_at) from appointments a where a.salon_id = s.id)))
        from salons s
       where not exists (select 1 from appointments a where a.salon_id = s.id and a.created_at >= now() - interval '14 days')
    ), '[]'::jsonb),
    'adoption', jsonb_build_object(
      'salons', (select count(*) from salons),
      'whatsapp', (select count(*) from private.salon_whatsapp),
      'agent', (select count(*) from private.salon_whatsapp_agent where enabled),
      'own_domain', (select count(*) from salons where custom_domain_status = 'ativo'),
      'reminders', (select count(*) from salons where auto_reminders),
      'return', (select count(*) from salons where auto_return),
      'with_logo', (select count(*) from salons where logo_url is not null)
    ),
    'people', jsonb_build_object(
      'users', (select count(*) from auth.users),
      'active_30d', (select count(*) from auth.users where last_sign_in_at >= now() - interval '30 days'),
      'new_30d', (select count(*) from auth.users where created_at >= now() - interval '30 days'),
      'with_push', (select count(distinct user_id) from push_subscriptions),
      'clients', (select count(*) from clients),
      'clients_with_account', (select count(*) from clients where user_id is not null)
    ),
    'appts', jsonb_build_object(
      'last_30d', (select count(*) from appointments where starts_at >= now() - interval '30 days' and starts_at < now()),
      'cancelled_30d', (select count(*) from appointments where starts_at >= now() - interval '30 days' and starts_at < now()
                          and status = 'cancelled'),
      'no_show_30d', (select count(*) from appointments where starts_at >= now() - interval '30 days' and starts_at < now()
                          and status = 'no_show'),
      'online_30d', (select count(*) from appointments where created_at >= now() - interval '30 days'
                          and source = 'client'),
      'created_30d', (select count(*) from appointments where created_at >= now() - interval '30 days')
    ),
    'reviews', jsonb_build_object(
      'count_30d', (select count(*) from reviews where created_at >= now() - interval '30 days'),
      'avg_30d', (select round(avg(salon_rating)::numeric, 2) from reviews where created_at >= now() - interval '30 days')
    )
  ) into v;
  return v;
end $$;

revoke all on function private.admin_log(text, uuid, text, jsonb) from public;
revoke execute on function public.admin_user_private(uuid) from public, anon;
revoke execute on function public.admin_update_user(uuid, text, text, text) from public, anon;
revoke execute on function public.admin_delete_user(uuid, text) from public, anon;
revoke execute on function public.admin_user_audit(uuid) from public, anon;
revoke execute on function public.admin_insights() from public, anon;
grant execute on function public.admin_user_private(uuid) to authenticated;
grant execute on function public.admin_update_user(uuid, text, text, text) to authenticated;
grant execute on function public.admin_delete_user(uuid, text) to authenticated;
grant execute on function public.admin_user_audit(uuid) to authenticated;
grant execute on function public.admin_insights() to authenticated;
