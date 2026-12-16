-- =====================================================================
-- Agendar para mais alguém (pai + filho, mãe + filha, casal...)
--
-- No passo a passo do link, depois de escolher o próprio horário, o
-- cliente toca em "+ Agendar para mais alguém", diz o nome da pessoa e o
-- serviço, e escolhe um horário perto do dele. Tudo é marcado de uma vez:
--   * os horários ficam no nome e no WhatsApp de quem marcou
--     (appointments.client_id) e cada um guarda para quem é (for_name);
--   * todos ganham o mesmo group_id, então contam como 1 visita no limite
--     de horários em aberto por WhatsApp e no limite de 3 visitas;
--   * os nomes ficam salvos no cadastro (clients.companions) para a
--     próxima vez;
--   * o lembrete vai uma vez só, com todos os horários da visita.
-- O dono escolhe em Ajustes quantas pessoas a mais por vez (0 desliga).
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================

alter table public.appointments add column if not exists for_name text;
do $$ begin
  alter table public.appointments
    add constraint appointments_for_name_len check (for_name is null or char_length(for_name) between 2 and 60);
exception when duplicate_object then null; end $$;

alter table public.clients add column if not exists companions text[] not null default '{}';

alter table public.salons add column if not exists party_max smallint not null default 3;
do $$ begin
  alter table public.salons add constraint salons_party_max_check check (party_max between 0 and 3);
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Marca a visita inteira. p_items: [{professional_id, service_id,
-- starts_at, for_name}] (for_name vazio = quem está marcando).
-- ---------------------------------------------------------------------
create or replace function private.book_party(p_items jsonb, p_name text, p_phone text)
returns uuid[]
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_salon uuid;
  v_tz text;
  v_party_max int;
  v_n int;
  v_people int;
  v_client public.clients;
  v_group uuid := gen_random_uuid();
  v_appt public.appointments;
  v_day date;
  v_first timestamptz;
  v_last timestamptz;
  v_tokens uuid[] := '{}';
  v_names text[] := '{}';
  it record;
begin
  if v_name is null or char_length(v_name) < 2 then raise exception 'Informe seu nome'; end if;
  if char_length(v_name) > 80 then raise exception 'Nome muito longo'; end if;
  if v_phone !~ '^55' then v_phone := '55' || v_phone; end if;
  if v_phone !~ '^55[0-9]{10,11}$' then
    raise exception 'Telefone inválido. Use DDD + número, ex.: 11 99999-9999';
  end if;

  if jsonb_typeof(p_items) <> 'array' then raise exception 'Escolha os horários'; end if;
  v_n := jsonb_array_length(p_items);
  if v_n < 1 then raise exception 'Escolha os horários'; end if;
  if v_n > 12 then raise exception 'Horários demais de uma vez. Fale com o salão pelo WhatsApp.'; end if;

  -- nomes das outras pessoas (vazio = quem marca)
  if exists (select 1 from jsonb_array_elements(p_items) e
              where nullif(trim(coalesce(e->>'for_name', '')), '') is not null
                and char_length(trim(e->>'for_name')) not between 2 and 60) then
    raise exception 'Escreva o nome da pessoa (de 2 a 60 letras).';
  end if;
  select count(distinct lower(trim(e->>'for_name'))) into v_people
    from jsonb_array_elements(p_items) e
   where nullif(trim(coalesce(e->>'for_name', '')), '') is not null;

  -- todos os profissionais do mesmo salão
  select min(p.salon_id::text)::uuid, count(distinct p.salon_id)
    into v_salon, v_n
    from jsonb_array_elements(p_items) e
    join public.professionals p on p.id = (e->>'professional_id')::uuid;
  if v_salon is null or v_n <> 1 then raise exception 'Profissional não encontrado'; end if;
  select timezone, party_max into v_tz, v_party_max from public.salons where id = v_salon;
  if v_people > coalesce(v_party_max, 0) then
    raise exception 'Este salão aceita marcar para no máximo % pessoa(s) a mais por vez.', coalesce(v_party_max, 0);
  end if;

  -- Proteção contra robôs (mesma regra do agendamento simples)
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

  -- no máximo 3 visitas futuras por telefone (a visita toda conta como uma)
  if (select count(distinct coalesce(group_id, id)) from public.appointments
       where client_id = v_client.id and status = 'confirmed' and starts_at > now()
         and not (payment_status is not distinct from 'pending' and hold_expires_at < now())) >= 3 then
    raise exception 'Você já tem 3 horários marcados. Fale com o salão pelo WhatsApp.';
  end if;

  for it in
    select (e->>'professional_id')::uuid as professional_id,
           (e->>'service_id')::uuid      as service_id,
           (e->>'starts_at')::timestamptz as starts_at,
           nullif(trim(regexp_replace(coalesce(e->>'for_name', ''), '\s+', ' ', 'g')), '') as for_name
      from jsonb_array_elements(p_items) e
     order by (e->>'starts_at')::timestamptz, nullif(trim(coalesce(e->>'for_name', '')), '') is not null
  loop
    v_appt := public._insert_appointment(it.professional_id, it.service_id, it.starts_at, v_client.id, 'client');

    -- a mesma pessoa não fica em dois lugares ao mesmo tempo
    if exists (select 1 from public.appointments a
                where a.group_id = v_group and a.status = 'confirmed'
                  and lower(coalesce(a.for_name, '')) = lower(coalesce(it.for_name, ''))
                  and a.starts_at < v_appt.ends_at and a.ends_at > v_appt.starts_at) then
      raise exception 'Dois serviços da mesma pessoa ficaram no mesmo horário. Escolha outro horário.';
    end if;

    if v_day is null then v_day := (v_appt.starts_at at time zone v_tz)::date;
    elsif (v_appt.starts_at at time zone v_tz)::date <> v_day then
      raise exception 'Todos os horários precisam ser no mesmo dia';
    end if;
    v_first := least(coalesce(v_first, v_appt.starts_at), v_appt.starts_at);
    v_last := greatest(coalesce(v_last, v_appt.ends_at), v_appt.ends_at);
    if v_last - v_first > interval '5 hours' then
      raise exception 'Os horários ficaram muito longe um do outro. Escolha horários mais próximos.';
    end if;

    -- período com sinal: não segura vários horários sem pagamento
    if coalesce(public.deposit_required(v_salon, v_appt.starts_at, v_appt.price_cents), 0) > 0 then
      raise exception 'Nesta data o salão pede sinal para confirmar. Agende um horário por vez.';
    end if;

    update public.appointments set group_id = v_group, for_name = it.for_name where id = v_appt.id;
    v_tokens := v_tokens || v_appt.manage_token;
    if it.for_name is not null then v_names := v_names || it.for_name; end if;
  end loop;

  -- guarda os nomes para a próxima vez (os mais recentes primeiro, até 8;
  -- Joãozinho e joãozinho contam como o mesmo nome)
  if array_length(v_names, 1) > 0 then
    update public.clients c
       set companions = (
         select coalesce(array_agg(w.n order by w.ord), '{}') from (
           select d.n, d.ord from (
             select distinct on (lower(z.n)) z.n, z.ord from (
               select x.n, x.ord from unnest(v_names) with ordinality as x(n, ord)
               union all
               select y.n, y.ord + 100 from unnest(c.companions) with ordinality as y(n, ord)
             ) z
             order by lower(z.n), z.ord
           ) d
           order by d.ord limit 8
         ) w
       )
     where c.id = v_client.id;
  end if;

  return v_tokens;
end $$;
revoke all on function private.book_party(jsonb, text, text) from public, anon, authenticated;

-- Com conta (o app chama com o cliente logado)
create or replace function public.book_party_as_guest(p_items jsonb, p_name text, p_phone text)
returns uuid[]
language plpgsql security definer set search_path = public, private as $$
begin
  if auth.uid() is null then raise exception 'Entre na sua conta para agendar.'; end if;
  return private.book_party(p_items, p_name, p_phone);
end $$;
revoke all on function public.book_party_as_guest(jsonb, text, text) from public, anon;
grant execute on function public.book_party_as_guest(jsonb, text, text) to authenticated;

-- Sem conta (salão com "agendar sem cadastro"): só o servidor do app chama
create or replace function public.book_party_without_login(p_secret text, p_items jsonb, p_name text, p_phone text)
returns uuid[]
language plpgsql security definer set search_path = public, private as $$
declare
  v_salon uuid;
begin
  perform private.check_push_secret(p_secret);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Escolha os horários';
  end if;
  select p.salon_id into v_salon from public.professionals p
   where p.id = (p_items->0->>'professional_id')::uuid;
  if v_salon is null then raise exception 'Profissional não encontrado'; end if;
  perform private.guest_booking_check(v_salon, p_phone);
  return private.book_party(p_items, p_name, p_phone);
end $$;
revoke all on function public.book_party_without_login(text, jsonb, text, text) from public;
grant execute on function public.book_party_without_login(text, jsonb, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Nomes salvos (para os botões "já marcou antes")
-- ---------------------------------------------------------------------
create or replace function public.my_companions(p_salon uuid)
returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((
    select c.companions from public.clients c
     where c.salon_id = p_salon
       and (c.user_id = auth.uid()
            or c.phone = (
              select case when x ~ '^55' then x else '55' || x end
                from (select regexp_replace(coalesce(u.raw_user_meta_data->>'phone', ''), '\D', '', 'g') as x
                        from auth.users u where u.id = auth.uid()) t
               where x <> ''))
     order by (c.user_id = auth.uid()) desc nulls last, cardinality(c.companions) desc
     limit 1), '{}');
$$;
revoke all on function public.my_companions(uuid) from public, anon;
grant execute on function public.my_companions(uuid) to authenticated;

create or replace function public.companions_for_phone(p_secret text, p_salon uuid, p_phone text)
returns text[]
language plpgsql stable security definer set search_path = public, private as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_out text[];
begin
  perform private.check_push_secret(p_secret);
  if v_phone !~ '^55' then v_phone := '55' || v_phone; end if;
  select companions into v_out from public.clients where salon_id = p_salon and phone = v_phone;
  return coalesce(v_out, '{}');
end $$;
revoke all on function public.companions_for_phone(text, uuid, text) from public;
grant execute on function public.companions_for_phone(text, uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- A página do agendamento mostra para quem é cada horário da visita
-- ---------------------------------------------------------------------
drop function if exists public.visit_by_token(uuid);
create function public.visit_by_token(p_token uuid)
returns table (
  manage_token uuid, status text, starts_at timestamptz, ends_at timestamptz,
  service_name text, professional_name text, prep_notes text, prep_confirm boolean, for_name text
)
language sql stable security definer set search_path = public as $$
  with me as (select id, group_id from public.appointments where manage_token = p_token)
  select a.manage_token, a.status::text, a.starts_at, a.ends_at,
         s.name, p.name, s.prep_notes, s.prep_confirm, a.for_name
    from me
    join public.appointments a
      on (me.group_id is not null and a.group_id = me.group_id) or a.id = me.id
    join public.services s on s.id = a.service_id
    join public.professionals p on p.id = a.professional_id
   order by a.starts_at;
$$;
revoke all on function public.visit_by_token(uuid) from public;
grant execute on function public.visit_by_token(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Lembrete único por visita: só o primeiro horário da visita manda o
-- lembrete, e a mensagem lista os outros ("Na mesma visita: 14:10 Corte
-- infantil (Joãozinho) com André"). Vale também para o combo.
-- ---------------------------------------------------------------------
create or replace function private.queue_client_message(
  p_salon uuid, p_client uuid, p_appointment uuid, p_kind text,
  p_push_title text, p_text text, p_path text, p_user uuid default null
) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  c public.clients;
  v_notif_kind text := case when p_kind like 'lembrete%' then 'lembrete' else p_kind end;
  v_text text := p_text;
  me public.appointments;
  v_tz text;
  v_more text;
begin
  select * into c from public.clients where id = p_client;
  if not found then return; end if;

  if p_kind like 'lembrete%' and p_appointment is not null then
    select * into me from public.appointments where id = p_appointment;
    if me.group_id is not null then
      -- outro horário da mesma visita vem antes (no mesmo horário, o de quem
      -- marcou vem primeiro): o lembrete vai por ele
      if exists (select 1 from public.appointments g
                  where g.group_id = me.group_id and g.id <> me.id and g.status = 'confirmed'
                    and (g.starts_at, g.for_name is not null, g.id) < (me.starts_at, me.for_name is not null, me.id)) then
        return;
      end if;
      select timezone into v_tz from public.salons where id = me.salon_id;
      select string_agg(to_char(g.starts_at at time zone v_tz, 'HH24:MI') || ' ' || s.name
                          || coalesce(' (' || g.for_name || ')', '') || ' com ' || p.name, '; ' order by g.starts_at)
        into v_more
        from public.appointments g
        join public.services s on s.id = g.service_id
        join public.professionals p on p.id = g.professional_id
       where g.group_id = me.group_id and g.id <> me.id and g.status = 'confirmed';
      if v_more is not null then
        v_text := v_text || E'\nNa mesma visita: ' || v_more || '.';
      end if;
      if me.for_name is not null then
        v_text := replace(v_text, 'do seu horário', 'do horário de ' || me.for_name);
      end if;
    end if;
  end if;

  insert into public.message_outbox (salon_id, client_id, appointment_id, kind, phone, body, link_path)
  values (p_salon, p_client, p_appointment, p_kind, c.phone,
          left(v_text || case when p_path is not null then E'\n\n{{link}}' else '' end, 1000), p_path);

  -- cliente com conta no app: também recebe a notificação no celular
  if coalesce(c.user_id, p_user) is not null and v_notif_kind <> 'teste' then
    insert into public.notifications (user_id, salon_id, appointment_id, kind, title, body, url)
    values (coalesce(c.user_id, p_user), p_salon, p_appointment, v_notif_kind, left(p_push_title, 200), left(v_text, 300),
            coalesce(p_path, '/minha-conta'));
  end if;
end $$;
revoke all on function private.queue_client_message(uuid, uuid, uuid, text, text, text, text, uuid) from public;

-- ---------------------------------------------------------------------
-- Remarcar pelo link mantém para quem é o horário (o horário do
-- Joãozinho remarcado continua sendo do Joãozinho). Igual ao de antes,
-- só com a linha do for_name.
-- ---------------------------------------------------------------------
create or replace function public.reschedule_by_token(p_token uuid, p_new_start timestamptz)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a public.appointments;
  min_hours int;
  v_new public.appointments;
begin
  select * into a from public.appointments where manage_token = p_token for update;
  if not found then raise exception 'Agendamento não encontrado'; end if;
  if a.status <> 'confirmed' then raise exception 'Este agendamento não está mais ativo'; end if;
  if a.payment_status = 'pending' then
    raise exception 'Pague o sinal antes de remarcar, ou desista e agende de novo.';
  end if;
  select cancel_min_hours into min_hours from public.salons where id = a.salon_id;
  if a.starts_at - now() < make_interval(hours => min_hours) then
    raise exception 'O prazo para remarcar pelo link acabou. Fale com o salão pelo WhatsApp.';
  end if;

  update public.appointments
     set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Remarcado pelo cliente'
   where id = a.id;
  v_new := public._insert_appointment(a.professional_id, a.service_id, p_new_start, a.client_id, 'client');

  if a.for_name is not null then
    update public.appointments set for_name = a.for_name where id = v_new.id;
  end if;

  -- o sinal já pago vai junto para o novo horário
  if a.payment_status = 'paid' then
    update public.appointments set deposit_cents = a.deposit_cents, payment_status = 'paid'
     where id = v_new.id;
    update public.appointments set payment_status = null where id = a.id;
    update public.payments set appointment_id = v_new.id, updated_at = now() where appointment_id = a.id;
  end if;
  return v_new.manage_token;
end $$;
