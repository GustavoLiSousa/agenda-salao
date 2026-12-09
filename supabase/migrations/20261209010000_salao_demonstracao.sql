-- =====================================================================
-- Salão de demonstração ("Bella Hair Studio")
--
-- Um salão fictício, cheio de dados (equipe, serviços, clientes, agenda passada
-- e futura, avaliações, produtos, pacotes), para apresentar o sistema.
--
--  * salons.is_demo marca o salão de demonstração.
--  * Nada sai para fora: toda mensagem de WhatsApp de salão demo vira "skipped".
--  * Não entra nos números do administrador (admin_insights / admin_salons)
--    nem na busca de salões do cliente.
--  * private.demo_create()  -> apaga e recria o salão demo do zero.
--  * private.demo_refresh() -> roda todo dia (pg_cron 03:00 de Brasília):
--    fecha o dia de ontem (atendido/faltou), cria novos agendamentos nos
--    próximos 21 dias e algumas avaliações novas. A agenda nunca fica vazia.
--
-- Rodar no SQL Editor do Supabase ANTES do merge do PR. Pode rodar mais de uma vez.
-- =====================================================================

alter table public.salons add column if not exists is_demo boolean not null default false;

-- ---------------------------------------------------------------------
-- Travas: salão demo nunca manda WhatsApp, e a geração automática de dados
-- não enche a auditoria nem os avisos da equipe.
-- ---------------------------------------------------------------------
create or replace function private.demo_outbox_guard()
returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  if exists (select 1 from public.salons s where s.id = new.salon_id and s.is_demo) then
    new.status := 'skipped';
    new.error := 'Salão de demonstração: nenhuma mensagem é enviada.';
  end if;
  return new;
end $$;

drop trigger if exists message_outbox_demo_guard on public.message_outbox;
create trigger message_outbox_demo_guard before insert on public.message_outbox
  for each row execute function private.demo_outbox_guard();

-- Enquanto private.demo_create/demo_refresh rodam (flag local da transação),
-- auditoria e avisos são descartados. O uso normal do salão demo continua igual.
create or replace function private.demo_seed_guard()
returns trigger language plpgsql as $$
begin
  if current_setting('agenda.demo_seed', true) = 'on' then return null; end if;
  return new;
end $$;

drop trigger if exists audit_logs_demo_guard on public.audit_logs;
create trigger audit_logs_demo_guard before insert on public.audit_logs
  for each row execute function private.demo_seed_guard();
drop trigger if exists notifications_demo_guard on public.notifications;
create trigger notifications_demo_guard before insert on public.notifications
  for each row execute function private.demo_seed_guard();

-- ---------------------------------------------------------------------
-- Painel do administrador: salão demo (e as contas demo) fora dos números
-- ---------------------------------------------------------------------
create or replace function public.admin_salons()
 returns table(id uuid, name text, slug text, whatsapp text, created_at timestamp with time zone, owners jsonb, team jsonb, clients_count bigint, appts_30d bigint, last_appt timestamp with time zone, price_cents integer, cycle text, next_due date, status text, notes text, last_payment date, plan_key text, extra_features text[], setup_fee_cents integer, setup_waived boolean, setup_paid_on date, custom_domain text, custom_domain_status text)
 language plpgsql stable security definer set search_path to 'public', 'auth'
as $function$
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
  where not s.is_demo
  order by s.name;
end $function$;

create or replace function public.admin_insights()
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'auth'
as $function$
declare
  v jsonb;
  d uuid[] := array(select id from public.salons where is_demo);  -- salões de demonstração (ficam de fora)
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  select jsonb_build_object(
    'salons_by_month', coalesce((
      select jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'),
               'salons', (select count(*) from salons s where date_trunc('month', s.created_at) = m and not s.is_demo),
               'users',  (select count(*) from auth.users u where date_trunc('month', u.created_at) = m
                            and coalesce(u.raw_app_meta_data->>'demo', '') <> 'true'),
               'appts',  (select count(*) from appointments a where date_trunc('month', a.starts_at) = m
                            and a.status not in ('cancelled', 'no_show') and a.salon_id <> all(d))) order by m)
        from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') m
    ), '[]'::jsonb),
    'by_plan', coalesce((
      select jsonb_agg(jsonb_build_object('plan', coalesce(p.name, 'Sem plano'), 'n', x.n) order by x.n desc)
        from (select l.plan_key, count(*) n from salons s left join salon_licenses l on l.salon_id = s.id
               where not s.is_demo group by l.plan_key) x
        left join plans p on p.key = x.plan_key
    ), '[]'::jsonb),
    'by_status', coalesce((
      select jsonb_object_agg(coalesce(st, 'teste'), n)
        from (select l.status st, count(*) n from salons s left join salon_licenses l on l.salon_id = s.id
               where not s.is_demo group by l.status) x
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
         where not s.is_demo
         group by s.id order by count(a.id) desc limit 10) z
    ), '[]'::jsonb),
    'quiet_salons', coalesce((
      select jsonb_agg(jsonb_build_object('name', s.name, 'slug', s.slug, 'id', s.id,
               'last', (select max(a.created_at) from appointments a where a.salon_id = s.id)))
        from salons s
       where not s.is_demo
         and not exists (select 1 from appointments a where a.salon_id = s.id and a.created_at >= now() - interval '14 days')
    ), '[]'::jsonb),
    'adoption', jsonb_build_object(
      'salons', (select count(*) from salons where not is_demo),
      'whatsapp', (select count(*) from private.salon_whatsapp where salon_id <> all(d)),
      'agent', (select count(*) from private.salon_whatsapp_agent where enabled and salon_id <> all(d)),
      'own_domain', (select count(*) from salons where custom_domain_status = 'ativo' and not is_demo),
      'reminders', (select count(*) from salons where auto_reminders and not is_demo),
      'return', (select count(*) from salons where auto_return and not is_demo),
      'with_logo', (select count(*) from salons where logo_url is not null and not is_demo)
    ),
    'people', jsonb_build_object(
      'users', (select count(*) from auth.users u where coalesce(u.raw_app_meta_data->>'demo', '') <> 'true'),
      'active_30d', (select count(*) from auth.users u where last_sign_in_at >= now() - interval '30 days'
                       and coalesce(u.raw_app_meta_data->>'demo', '') <> 'true'),
      'new_30d', (select count(*) from auth.users u where created_at >= now() - interval '30 days'
                    and coalesce(u.raw_app_meta_data->>'demo', '') <> 'true'),
      'with_push', (select count(distinct ps.user_id) from push_subscriptions ps
                      join auth.users u on u.id = ps.user_id
                     where coalesce(u.raw_app_meta_data->>'demo', '') <> 'true'),
      'clients', (select count(*) from clients where salon_id <> all(d)),
      'clients_with_account', (select count(*) from clients where user_id is not null and salon_id <> all(d))
    ),
    'appts', jsonb_build_object(
      'last_30d', (select count(*) from appointments where starts_at >= now() - interval '30 days' and starts_at < now()
                     and salon_id <> all(d)),
      'cancelled_30d', (select count(*) from appointments where starts_at >= now() - interval '30 days' and starts_at < now()
                          and status = 'cancelled' and salon_id <> all(d)),
      'no_show_30d', (select count(*) from appointments where starts_at >= now() - interval '30 days' and starts_at < now()
                          and status = 'no_show' and salon_id <> all(d)),
      'online_30d', (select count(*) from appointments where created_at >= now() - interval '30 days'
                          and source = 'client' and salon_id <> all(d)),
      'created_30d', (select count(*) from appointments where created_at >= now() - interval '30 days' and salon_id <> all(d))
    ),
    'reviews', jsonb_build_object(
      'count_30d', (select count(*) from reviews where created_at >= now() - interval '30 days' and salon_id <> all(d)),
      'avg_30d', (select round(avg(salon_rating)::numeric, 2) from reviews
                   where created_at >= now() - interval '30 days' and salon_id <> all(d))
    )
  ) into v;
  return v;
end $function$;

-- ---------------------------------------------------------------------
-- Gerador de agenda: preenche um dia do salão demo, profissional por
-- profissional, dentro do horário de trabalho, sem sobrepor horários.
-- p_prob = chance de cada horário livre virar agendamento.
-- ---------------------------------------------------------------------
create table if not exists private.demo_people (
  client_id uuid primary key references public.clients(id) on delete cascade,
  male boolean not null default false
);

create or replace function private.demo_fill_day(p_salon uuid, p_day date, p_prob double precision, p_with_past boolean default false)
returns int language plpgsql security definer set search_path = public, private as $$
declare
  v_tz text;
  pro record;
  wh record;
  v_svc uuid[];
  v_dur int[];
  v_price int[];
  v_n int;
  v_i int;
  v_men uuid[];
  v_women uuid[];
  v_pool uuid[];
  v_is_barber boolean;
  v_cur timestamptz;
  v_lim timestamptz;
  v_end timestamptz;
  v_client uuid;
  v_created timestamptz;
  v_count int := 0;
begin
  select timezone into v_tz from public.salons where id = p_salon and is_demo;
  if v_tz is null then return 0; end if;

  -- clientes mais antigos aparecem mais (fiéis); os do fim da lista, de vez em quando
  select array_agg(dp.client_id order by c.created_at, c.id) filter (where dp.male),
         array_agg(dp.client_id order by c.created_at, c.id) filter (where not dp.male)
    into v_men, v_women
    from private.demo_people dp join public.clients c on c.id = dp.client_id
   where c.salon_id = p_salon;
  if v_women is null then return 0; end if;

  for pro in
    select p.id from public.professionals p
     where p.salon_id = p_salon and p.active and p.archived_at is null
  loop
    select array_agg(s.id order by s.sort_order), array_agg(coalesce(ps.duration_min, s.duration_min) order by s.sort_order),
           array_agg(coalesce(ps.price_cents, s.price_cents) order by s.sort_order),
           bool_or(s.category = 'Barba')
      into v_svc, v_dur, v_price, v_is_barber
      from public.professional_services ps join public.services s on s.id = ps.service_id
     where ps.professional_id = pro.id and s.active and s.archived_at is null;
    v_n := coalesce(array_length(v_svc, 1), 0);
    if v_n = 0 then continue; end if;

    for wh in
      select start_time, end_time from public.working_hours
       where professional_id = pro.id and weekday = extract(dow from p_day)::int
       order by start_time
    loop
      v_cur := (p_day + wh.start_time) at time zone v_tz;
      v_lim := (p_day + wh.end_time) at time zone v_tz;
      while v_cur < v_lim loop
        -- serviço: os longos (mechas, progressiva...) saem menos
        v_i := 1 + floor(random() * v_n)::int;
        if v_dur[v_i] >= 120 and random() < 0.75 then v_i := 1 + floor(random() * v_n)::int; end if;
        v_end := v_cur + make_interval(mins => v_dur[v_i]);

        if v_end <= v_lim and v_cur > now() - interval '400 days'
           and (p_with_past or p_day < (now() at time zone v_tz)::date or v_cur > now() + interval '30 minutes')
           and random() < p_prob
           and not exists (select 1 from public.appointments a
                            where a.professional_id = pro.id and a.status in ('confirmed', 'completed', 'no_show')
                              and a.starts_at < v_end and a.ends_at > v_cur)
           and not exists (select 1 from public.time_blocks b
                            where b.professional_id = pro.id and b.starts_at < v_end and b.ends_at > v_cur)
        then
          v_pool := case when v_is_barber then coalesce(v_men, v_women)
                         when random() < 0.08 and v_men is not null then v_men
                         else v_women end;
          v_client := v_pool[1 + floor(array_length(v_pool, 1) * power(random(), 1.25))::int];
          v_created := least(now() - interval '5 minutes',
                             v_cur - make_interval(hours => 2 + floor(random() * 24 * 9)::int));
          if v_cur > now() then
            v_created := greatest(v_created, now() - interval '20 days');
          end if;
          insert into public.appointments
            (salon_id, professional_id, client_id, service_id, starts_at, ends_at, status, price_cents, source, created_at)
          values
            (p_salon, pro.id, v_client, v_svc[v_i], v_cur, v_end, 'confirmed', v_price[v_i],
             case when random() < 0.65 then 'client' else 'salon' end, v_created);
          v_count := v_count + 1;
          v_cur := v_end;
        else
          v_cur := v_cur + interval '30 minutes';
        end if;
      end loop;
    end loop;
  end loop;
  return v_count;
end $$;

-- Fecha o que já passou: atendido (a maioria), faltou ou desmarcado
create or replace function private.demo_close_past(p_salon uuid, p_cancel boolean)
returns void language plpgsql security definer set search_path = public, private as $$
begin
  update public.appointments a set
    status = x.st::public.appointment_status,
    cancelled_at = case when x.st = 'cancelled' then a.starts_at - make_interval(hours => 3 + floor(random() * 60)::int) end,
    cancel_reason = case when x.st = 'cancelled' then
      (array['Imprevisto no trabalho', 'Cliente remarcou para outra semana', 'Desmarcado pelo salão', 'Ficou doente'])[1 + floor(random() * 4)::int] end
  from (select id, case when r < 0.05 then 'no_show'
                        when p_cancel and r < 0.13 then 'cancelled'
                        else 'completed' end as st
          from (select id, random() as r from public.appointments
                 where salon_id = p_salon and status = 'confirmed' and ends_at < now()) y) x
  where a.id = x.id;
end $$;

-- Avaliações para parte dos atendimentos recentes
create or replace function private.demo_reviews(p_salon uuid, p_since timestamptz, p_share double precision)
returns void language plpgsql security definer set search_path = public, private as $$
declare
  r record;
  v_star int;
  v_rep boolean;
  v_comments text[] := array[
    'Amei o resultado, super recomendo!', 'Atendimento impecável, ambiente muito agradável.',
    'Sempre saio daqui feliz. Equipe nota 10.', 'Pontual e caprichosa, voltarei com certeza.',
    'Melhor salão do bairro!', 'Gostei muito, só demorou um pouquinho para começar.',
    'Profissional muito atenciosa, entendeu exatamente o que eu queria.', 'Café delicioso e atendimento ótimo.',
    'Agendar pelo link é muito prático.', 'Ficou lindo, obrigada!', null, null, null];
begin
  for r in
    select a.id, a.client_id, a.professional_id, a.ends_at from public.appointments a
     where a.salon_id = p_salon and a.status = 'completed' and a.ends_at >= p_since and a.ends_at < now()
       and not exists (select 1 from public.reviews rv where rv.appointment_id = a.id)
       and random() < p_share
  loop
    v_star := case when random() < 0.78 then 5 when random() < 0.85 then 4 else 3 end;
    v_rep := random() < 0.35;
    insert into public.reviews (salon_id, appointment_id, client_id, professional_id, salon_rating, professional_rating,
                                comment, reply, replied_at, created_at)
    values (p_salon, r.id, r.client_id, r.professional_id, v_star,
            least(5, v_star + case when random() < 0.3 then 1 else 0 end),
            case when v_star = 3 then 'Gostei, mas atrasou uns 20 minutos.' else v_comments[1 + floor(random() * array_length(v_comments, 1))::int] end,
            case when v_rep then 'Obrigada pelo carinho! Te esperamos de novo 💜' end,
            case when v_rep then least(now(), r.ends_at + interval '1 day') end,
            least(now(), r.ends_at + make_interval(hours => 1 + floor(random() * 20)::int)));
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Renovação diária (pg_cron): ontem vira histórico, próximos 21 dias
-- recebem novos agendamentos aos poucos, como num salão de verdade.
-- ---------------------------------------------------------------------
create or replace function private.demo_refresh()
returns void language plpgsql security definer set search_path = public, private as $$
declare
  s record;
  v_today date;
  d int;
begin
  perform set_config('agenda.demo_seed', 'on', true);
  for s in select id, timezone from public.salons where is_demo loop
    v_today := (now() at time zone s.timezone)::date;
    perform private.demo_close_past(s.id, true);
    -- algumas desmarcações no futuro
    update public.appointments set status = 'cancelled', cancelled_at = now(),
           cancel_reason = (array['Imprevisto no trabalho', 'Cliente remarcou para outra semana', 'Viagem'])[1 + floor(random() * 3)::int]
     where salon_id = s.id and status = 'confirmed' and starts_at > now() + interval '1 day' and random() < 0.012;
    for d in 0..21 loop
      perform private.demo_fill_day(s.id, v_today + d, case when d <= 2 then 0.12 else 0.06 end);
    end loop;
    perform private.demo_reviews(s.id, now() - interval '2 days', 0.3);
    -- histórico com mais de 1 ano é apagado para o banco não crescer à toa
    delete from public.appointments where salon_id = s.id and starts_at < now() - interval '400 days';
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Apaga o salão demo (e as contas demo)
-- ---------------------------------------------------------------------
create or replace function private.demo_delete()
returns void language plpgsql security definer set search_path = public, private as $$
declare v uuid;
begin
  perform set_config('agenda.demo_seed', 'on', true);
  for v in select id from public.salons where is_demo loop
    delete from public.package_uses where client_package_id in (select id from public.client_packages where salon_id = v);
    delete from public.client_packages where salon_id = v;
    delete from public.reviews where salon_id = v;
    delete from public.appointments where salon_id = v;
    delete from public.salons where id = v;
  end loop;
  delete from auth.users where raw_app_meta_data->>'demo' = 'true';
end $$;

-- ---------------------------------------------------------------------
-- Cria o salão demo do zero
-- ---------------------------------------------------------------------
create or replace function private.demo_create()
returns text language plpgsql security definer set search_path = public, private, extensions as $$
declare
  v_salon  constant uuid := 'de300000-0000-4000-8000-000000000001';
  v_owner  constant uuid := 'de300000-0000-4000-8000-000000000901';
  v_prouser constant uuid := 'de300000-0000-4000-8000-000000000902';
  p_carla  constant uuid := 'de300000-0000-4000-8000-000000000101';
  p_fer    constant uuid := 'de300000-0000-4000-8000-000000000102';
  p_rafa   constant uuid := 'de300000-0000-4000-8000-000000000103';
  p_ju     constant uuid := 'de300000-0000-4000-8000-000000000104';
  p_pat    constant uuid := 'de300000-0000-4000-8000-000000000105';
  v_pw text := 'Demo@2026';
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  d int;
  u record;
  v_total int;
begin
  perform private.demo_delete();
  perform set_config('agenda.demo_seed', 'on', true);

  -- contas de login (e-mails example.com: domínio reservado, nunca recebe e-mail)
  for u in select * from (values
    (v_owner, 'dono.demo@example.com', 'Marina Costa (demonstração)'),
    (v_prouser, 'profissional.demo@example.com', 'Carla Mendes (demonstração)')) t(id, email, nm)
  loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change,
                            email_change_token_current, phone_change, phone_change_token, reauthentication_token)
    values ('00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
            extensions.crypt(v_pw, extensions.gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"],"demo":true}'::jsonb,
            jsonb_build_object('full_name', u.nm, 'email_verified', true),
            now() - interval '200 days', now(), '', '', '', '', '', '', '', '');
    insert into auth.identities (user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (u.id, u.id::text, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
            'email', now(), now(), now());
  end loop;

  -- salão (sem WhatsApp e sem localização: não aparece em "perto de você")
  insert into public.salons (id, slug, name, address, instagram, is_demo, created_at, cancel_min_hours, inactive_after_days,
                             loyalty_visits, loyalty_reward, welcome_text, brand_color, brand_color_2,
                             auto_reminders, auto_waitlist, auto_return, return_days_first, return_days_second,
                             return_coupon, auto_nps, auto_recovery,
                             amenities, parking, parking_note, payment_methods, amenities_note)
  values (v_salon, 'bella-hair-demo', 'Bella Hair Studio', 'Av. das Flores, 1000 - Jardim Exemplo, São Paulo - SP',
          null, true, now() - interval '200 days', 2, 45,
          10, 'Uma hidratação grátis', 'Bem-vinda ao Bella Hair! Escolha o serviço e o melhor horário para você.',
          '#7c3aed', '#ec4899',
          true, true, true, 30, 45, '10% de desconto no próximo serviço', true, false,
          array['wifi', 'ar', 'cafe', 'acessivel'], 'gratis', '2 vagas em frente ao salão',
          array['pix', 'dinheiro', 'debito', 'credito', 'parcelado'], 'Sala climatizada e música ambiente.');

  update public.salon_licenses set plan_key = 'premium', status = 'ativa', price_cents = 0, cycle = 'mensal',
         next_due = date '2099-12-31', setup_waived = true, notes = 'Salão de demonstração (não cobrar).'
   where salon_id = v_salon;
  insert into public.salon_licenses (salon_id, plan_key, status, price_cents, cycle, next_due, setup_waived, notes)
  values (v_salon, 'premium', 'ativa', 0, 'mensal', date '2099-12-31', true, 'Salão de demonstração (não cobrar).')
  on conflict (salon_id) do nothing;

  -- equipe
  insert into public.professionals (id, salon_id, name, bio, slot_step_min, release_days_ahead, sort_order, created_at) values
    (p_carla, v_salon, 'Carla Mendes', 'Cabeleireira e colorista há 12 anos. Especialista em loiros e mechas.', 15, 30, 1, now() - interval '200 days'),
    (p_fer,   v_salon, 'Fernanda Lopes', 'Cortes femininos, escova e progressiva sem formol.', 15, 30, 2, now() - interval '200 days'),
    (p_rafa,  v_salon, 'Rafael Souza', 'Barbeiro: cortes masculinos, degradê e barba na navalha.', 15, 30, 3, now() - interval '190 days'),
    (p_ju,    v_salon, 'Juliana Prado', 'Manicure e pedicure. Alongamento em gel e nail art.', 15, 30, 4, now() - interval '180 days'),
    (p_pat,   v_salon, 'Patrícia Alves', 'Design de sobrancelhas, henna e limpeza de pele.', 15, 30, 5, now() - interval '150 days');

  insert into public.salon_members (salon_id, user_id, role, professional_id) values
    (v_salon, v_owner, 'owner', null),
    (v_salon, v_prouser, 'professional', p_carla);
  update public.professionals set user_id = v_prouser where id = p_carla;

  insert into public.professional_commissions (professional_id, salon_id, mode, pct, product_pct) values
    (p_carla, v_salon, 'pct', 45, 10), (p_fer, v_salon, 'pct', 40, 10), (p_rafa, v_salon, 'pct', 50, 10),
    (p_ju, v_salon, 'pct', 50, 5), (p_pat, v_salon, 'pct', 45, 5);

  -- serviços
  insert into public.services (id, salon_id, name, category, description, price_cents, duration_min, return_every_days, sort_order) values
    ('de300000-0000-4000-8000-000000000201', v_salon, 'Corte feminino', 'Cabelo', 'Lavagem, corte e finalização.', 9000, 60, 45, 1),
    ('de300000-0000-4000-8000-000000000202', v_salon, 'Escova', 'Cabelo', 'Escova lisa ou modelada.', 6000, 45, 7, 2),
    ('de300000-0000-4000-8000-000000000203', v_salon, 'Hidratação', 'Cabelo', 'Tratamento com máscara e escova.', 8500, 45, 20, 3),
    ('de300000-0000-4000-8000-000000000204', v_salon, 'Coloração (raiz)', 'Coloração', 'Retoque de raiz com finalização.', 14000, 90, 35, 4),
    ('de300000-0000-4000-8000-000000000205', v_salon, 'Mechas / luzes', 'Coloração', 'Mechas com tonalização.', 38000, 180, 90, 5),
    ('de300000-0000-4000-8000-000000000206', v_salon, 'Progressiva', 'Cabelo', 'Progressiva sem formol.', 32000, 150, 90, 6),
    ('de300000-0000-4000-8000-000000000207', v_salon, 'Corte masculino', 'Barba', 'Corte na máquina e tesoura.', 5000, 30, 21, 7),
    ('de300000-0000-4000-8000-000000000208', v_salon, 'Barba completa', 'Barba', 'Toalha quente e navalha.', 4000, 30, 15, 8),
    ('de300000-0000-4000-8000-000000000209', v_salon, 'Corte + barba', 'Barba', 'O combo mais pedido.', 8000, 60, 21, 9),
    ('de300000-0000-4000-8000-000000000210', v_salon, 'Manicure', 'Unhas', null, 3500, 45, 10, 10),
    ('de300000-0000-4000-8000-000000000211', v_salon, 'Pedicure', 'Unhas', null, 4000, 45, 15, 11),
    ('de300000-0000-4000-8000-000000000212', v_salon, 'Mão e pé', 'Unhas', null, 7000, 75, 15, 12),
    ('de300000-0000-4000-8000-000000000213', v_salon, 'Alongamento em gel', 'Unhas', 'Alongamento com acabamento natural.', 16000, 120, 21, 13),
    ('de300000-0000-4000-8000-000000000214', v_salon, 'Design de sobrancelha', 'Sobrancelha', null, 4500, 30, 20, 14),
    ('de300000-0000-4000-8000-000000000215', v_salon, 'Design com henna', 'Sobrancelha', null, 6000, 45, 20, 15),
    ('de300000-0000-4000-8000-000000000216', v_salon, 'Limpeza de pele', 'Estética', 'Limpeza profunda com extração.', 15000, 75, 30, 16),
    ('de300000-0000-4000-8000-000000000217', v_salon, 'Depilação de buço', 'Estética', null, 2000, 15, 30, 17);
  update public.services set prep_notes = 'Venha com o cabelo sem creme e sem óleo. Se tiver feito química nos últimos 30 dias, avise antes.'
   where id in ('de300000-0000-4000-8000-000000000204', 'de300000-0000-4000-8000-000000000205', 'de300000-0000-4000-8000-000000000206');

  insert into public.professional_services (professional_id, service_id)
  select p, ('de300000-0000-4000-8000-0000000002' || lpad(s::text, 2, '0'))::uuid
    from (values (p_carla, array[1, 2, 3, 4, 5]), (p_fer, array[1, 2, 3, 6]), (p_rafa, array[7, 8, 9]),
                 (p_ju, array[10, 11, 12, 13]), (p_pat, array[14, 15, 16, 17])) t(p, arr),
         unnest(t.arr) s;

  -- horários (0 = domingo). Vários intervalos = pausa para almoço
  insert into public.working_hours (professional_id, weekday, start_time, end_time)
  select p_carla, wd, t.s, t.e from generate_series(2, 6) wd, (values (time '09:00', time '12:00'), (time '13:00', time '19:00')) t(s, e)
  union all
  select p_fer, wd, t.s, t.e from generate_series(1, 5) wd, (values (time '10:00', time '14:00'), (time '15:00', time '20:00')) t(s, e)
  union all select p_fer, 6, '09:00', '15:00'
  union all
  select p_rafa, wd, t.s, t.e from generate_series(2, 6) wd, (values (time '09:00', time '12:00'), (time '13:00', time '20:00')) t(s, e)
  union all
  select p_ju, wd, t.s, t.e from generate_series(1, 6) wd, (values (time '09:00', time '12:00'), (time '13:00', time '18:00')) t(s, e)
  union all
  select p_pat, wd, t.s, t.e from generate_series(2, 6) wd, (values (time '10:00', time '13:00'), (time '14:00', time '19:00')) t(s, e);

  -- uma folga e uma consulta já marcadas (aparecem como bloqueio na agenda)
  insert into public.time_blocks (professional_id, starts_at, ends_at, reason) values
    (p_ju, ((v_today + 9) + time '09:00') at time zone 'America/Sao_Paulo', ((v_today + 9) + time '18:00') at time zone 'America/Sao_Paulo', 'Folga'),
    (p_carla, ((v_today + 4) + time '15:00') at time zone 'America/Sao_Paulo', ((v_today + 4) + time '17:00') at time zone 'America/Sao_Paulo', 'Consulta médica');

  -- clientes fictícios: WhatsApp (11) 90000-0xxx (sequência de teste, nada é enviado)
  with fem(f) as (select array['Ana', 'Camila', 'Juliana', 'Larissa', 'Fernanda', 'Patrícia', 'Mariana', 'Beatriz', 'Gabriela',
      'Letícia', 'Amanda', 'Bruna', 'Carolina', 'Aline', 'Vanessa', 'Renata', 'Tatiane', 'Daniela', 'Priscila', 'Isabela',
      'Natália', 'Jéssica', 'Luana', 'Rafaela', 'Sabrina', 'Débora', 'Cristina', 'Helena', 'Lívia', 'Paula', 'Viviane',
      'Raquel', 'Sônia', 'Eduarda', 'Yasmin', 'Clara', 'Rebeca', 'Lorena', 'Marta', 'Giovana', 'Simone', 'Kátia', 'Bianca',
      'Flávia', 'Elaine', 'Roberta', 'Michele', 'Lúcia', 'Adriana', 'Sandra', 'Tainá', 'Manuela', 'Alice', 'Laura',
      'Valentina', 'Sophia', 'Heloísa', 'Cecília', 'Vitória', 'Lara']),
  mas(m) as (select array['Lucas', 'Pedro', 'Gustavo', 'Thiago', 'Felipe', 'Rodrigo', 'Marcelo', 'André', 'Bruno', 'Diego',
      'Leonardo', 'Vinícius', 'Carlos', 'Mateus', 'João', 'Renan', 'Fábio', 'Caio', 'Ricardo', 'Henrique', 'Eduardo',
      'Rafael', 'Daniel', 'Gabriel', 'Murilo', 'Otávio', 'Samuel', 'Igor', 'Alexandre', 'Paulo', 'Sérgio', 'Wesley',
      'Arthur', 'Enzo', 'Davi', 'Heitor', 'Miguel', 'Bernardo', 'Leandro', 'Márcio']),
  sob(s) as (select array['Rocha', 'Ferreira', 'Martins', 'Gomes', 'Ribeiro', 'Lima', 'Alves', 'Santos', 'Souza', 'Carvalho',
      'Oliveira', 'Pereira', 'Dias', 'Barbosa', 'Teixeira', 'Moreira', 'Nunes', 'Castro', 'Melo', 'Araújo', 'Cardoso',
      'Freitas', 'Correia', 'Pinto', 'Monteiro', 'Vieira', 'Mendes', 'Duarte', 'Batista', 'Fernandes', 'Costa', 'Azevedo',
      'Ramos', 'Machado', 'Lopes', 'Nascimento', 'Farias', 'Campos', 'Siqueira', 'Rezende']),
  -- 450 mulheres e 150 homens, nomes sem repetir
  nomes(n, nome, male) as (
    select n, f[(n - 1) % 60 + 1] || ' ' || s[(((n - 1) / 60) * 13 + (n - 1) % 60) % 40 + 1], false
      from generate_series(1, 450) n, fem, sob
    union all
    select n, m[(n - 451) % 40 + 1] || ' ' || s[(((n - 451) / 40) * 11 + ((n - 451) % 40) * 3) % 40 + 1], true
      from generate_series(451, 600) n, mas, sob
  ), ins as (
    insert into public.clients (salon_id, phone, name, birthday, created_at, accepts_marketing,
                                notes, pref_drink, pref_talk, pref_ac, allergies)
    select v_salon, '551190000' || lpad(n::text, 4, '0'), nome,
           -- uns 6 fazem aniversário neste mês
           case when n % 12 = 0 then make_date(1975 + n % 25, extract(month from v_today)::int, 1 + n % 27)
                else make_date(1970 + (n * 7) % 35, 1 + (n * 5) % 12, 1 + (n * 3) % 28) end,
           now() - make_interval(days => 60 + (n * 37) % 140),
           n % 9 <> 0,
           case n when 1 then 'Prefere a Carla. Loiro platinado, tonalizar sempre.'
                  when 3 then 'Chega sempre 10 min antes.'
                  when 7 then 'Cabelo fino, usar pouco produto.'
                  when 12 then 'Gosta de pagar no PIX.'
                  when 455 then 'Degradê baixo, barba desenhada.'
                  when 20 then 'Indicou 3 amigas.' end,
           case when n % 4 = 0 then 'cafe' when n % 4 = 1 then 'agua' when n % 7 = 0 then 'cha' end,
           case when n % 3 = 0 then 'conversa' when n % 5 = 0 then 'silencio' end,
           case when n % 6 = 0 then 'fraco' end,
           case n when 4 then 'Alergia a amônia' when 15 then 'Pele sensível a cera quente' end
      from nomes
    returning id, phone
  )
  insert into private.demo_people (client_id, male)
  select ins.id, nomes.male from ins join nomes on '551190000' || lpad(nomes.n::text, 4, '0') = ins.phone;

  -- histórico: últimos 150 dias
  for d in reverse 150..0 loop
    perform private.demo_fill_day(v_salon, v_today - d, 0.68, true);
  end loop;
  perform private.demo_close_past(v_salon, true);

  -- futuro: hoje bem cheio, mais vazio quanto mais longe (enche aos poucos todo dia)
  for d in 0..21 loop
    perform private.demo_fill_day(v_salon, v_today + d, 1 - power(0.94, 22 - d));
  end loop;
  -- algumas desmarcações já registradas no futuro
  update public.appointments set status = 'cancelled', cancelled_at = now() - interval '1 day',
         cancel_reason = 'Cliente remarcou para outra semana'
   where salon_id = v_salon and status = 'confirmed' and starts_at > now() + interval '1 day' and random() < 0.04;

  perform private.demo_reviews(v_salon, now() - interval '120 days', 0.25);

  -- clientes "nasceram" antes do primeiro agendamento
  update public.clients c set created_at = least(c.created_at, f.first_at)
    from (select client_id, min(created_at) - interval '1 hour' as first_at from public.appointments
           where salon_id = v_salon group by client_id) f
   where f.client_id = c.id;

  -- pacotes e produtos
  insert into public.packages (id, salon_id, name, description, price_cents, validity_days, sort_order) values
    ('de300000-0000-4000-8000-000000000301', v_salon, 'Pacote 4 escovas', 'Quatro escovas para usar em até 60 dias.', 20000, 60, 1),
    ('de300000-0000-4000-8000-000000000302', v_salon, 'Clube da barba', 'Quatro barbas completas por mês.', 13000, 30, 2);
  insert into public.package_items (package_id, service_id, quantity) values
    ('de300000-0000-4000-8000-000000000301', 'de300000-0000-4000-8000-000000000202', 4),
    ('de300000-0000-4000-8000-000000000302', 'de300000-0000-4000-8000-000000000208', 4);

  insert into public.products (salon_id, name, brand, category, cost_cents, price_cents, quantity, min_quantity, for_sale) values
    (v_salon, 'Shampoo reconstrução 300ml', 'Linha Exemplo', 'Cabelo', 3200, 6900, 14, 5, true),
    (v_salon, 'Máscara de hidratação 250g', 'Linha Exemplo', 'Cabelo', 4100, 8900, 3, 5, true),
    (v_salon, 'Óleo finalizador 60ml', 'Linha Exemplo', 'Cabelo', 2500, 5900, 9, 4, true),
    (v_salon, 'Pomada modeladora', 'Barber Exemplo', 'Barba', 1800, 4500, 11, 4, true),
    (v_salon, 'Óleo para barba 30ml', 'Barber Exemplo', 'Barba', 1500, 3900, 2, 4, true),
    (v_salon, 'Esmalte cremoso', 'Cores Exemplo', 'Unhas', 450, 1200, 46, 20, true),
    (v_salon, 'Pó descolorante 500g', 'Linha Exemplo', 'Uso interno', 6800, 0, 4, 2, false),
    (v_salon, 'Henna para sobrancelha', 'Design Exemplo', 'Sobrancelha', 3500, 0, 6, 2, false);

  select count(*) into v_total from public.appointments where salon_id = v_salon;
  return 'Salão demo criado: ' || v_total || ' agendamentos, '
         || (select count(*) from public.clients where salon_id = v_salon) || ' clientes.';
end $$;

revoke all on function private.demo_create(), private.demo_refresh(), private.demo_delete(),
  private.demo_fill_day(uuid, date, double precision, boolean), private.demo_close_past(uuid, boolean),
  private.demo_reviews(uuid, timestamptz, double precision) from public, anon, authenticated;

-- Renovação diária às 03:00 de Brasília (06:00 UTC)
select cron.unschedule(jobid) from cron.job where jobname = 'demo-salao-diario';
select cron.schedule('demo-salao-diario', '0 6 * * *', 'select private.demo_refresh()');
