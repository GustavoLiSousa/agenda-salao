-- =====================================================================
-- Etapa: combos, preparo do serviço e preferências do cliente
--
-- 1. Preparo / contraindicação por serviço: o cliente vê na hora de
--    agendar ("Vá sem maquiagem nos olhos", "Teste de mecha antes"...).
-- 2. Agendamento de vários serviços no mesmo dia (combo): os horários
--    ficam ligados por group_id e são marcados juntos, tudo ou nada.
-- 3. Carteira de preferências do cliente (bebida, conversa, ar, alergias,
--    sensibilidade), que o profissional vê na agenda.
--
-- Só adiciona colunas, um gatilho e funções novas. Não reescreve nenhuma
-- função que já existe. Pode rodar mais de uma vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Preparo do serviço
-- ---------------------------------------------------------------------
alter table public.services
  add column if not exists prep_notes   text,
  add column if not exists prep_confirm boolean not null default false;
do $$ begin
  alter table public.services add constraint services_prep_notes_len check (char_length(prep_notes) <= 600);
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 2. Combo: vários serviços na mesma visita
-- ---------------------------------------------------------------------
alter table public.appointments add column if not exists group_id uuid;
create index if not exists appointments_group_idx on public.appointments (group_id) where group_id is not null;

-- p_items: [{"professional_id": "...", "service_id": "...", "starts_at": "2026-12-05T13:00:00Z"}, ...]
-- Devolve os links (manage_token) de cada horário, na ordem da visita.
create or replace function public.book_combo_as_guest(p_items jsonb, p_name text, p_phone text)
returns uuid[]
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_salon uuid;
  v_tz text;
  v_client public.clients;
  v_group uuid := gen_random_uuid();
  v_appt public.appointments;
  v_prev_end timestamptz;
  v_day date;
  v_tokens uuid[] := '{}';
  v_n int;
  it record;
begin
  if v_name is null or char_length(v_name) < 2 then raise exception 'Informe seu nome'; end if;
  if char_length(v_name) > 80 then raise exception 'Nome muito longo'; end if;
  if v_phone !~ '^55' then v_phone := '55' || v_phone; end if;
  if v_phone !~ '^55[0-9]{10,11}$' then
    raise exception 'Telefone inválido. Use DDD + número, ex.: 11 99999-9999';
  end if;

  if jsonb_typeof(p_items) <> 'array' then raise exception 'Escolha os serviços'; end if;
  v_n := jsonb_array_length(p_items);
  if v_n < 2 then raise exception 'Escolha pelo menos dois serviços'; end if;
  if v_n > 4 then raise exception 'No máximo 4 serviços por visita'; end if;

  -- todos os profissionais do mesmo salão
  select min(p.salon_id::text)::uuid, count(distinct p.salon_id)
    into v_salon, v_n
    from jsonb_array_elements(p_items) e
    join public.professionals p on p.id = (e->>'professional_id')::uuid;
  if v_salon is null or v_n <> 1 then raise exception 'Profissional não encontrado'; end if;
  select timezone into v_tz from public.salons where id = v_salon;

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

  -- no máximo 3 visitas futuras por telefone (um combo conta como uma visita)
  if (select count(distinct coalesce(group_id, id)) from public.appointments
       where client_id = v_client.id and status = 'confirmed' and starts_at > now()
         and not (payment_status is not distinct from 'pending' and hold_expires_at < now())) >= 3 then
    raise exception 'Você já tem 3 horários marcados. Fale com o salão pelo WhatsApp.';
  end if;

  for it in
    select (e->>'professional_id')::uuid as professional_id,
           (e->>'service_id')::uuid      as service_id,
           (e->>'starts_at')::timestamptz as starts_at
      from jsonb_array_elements(p_items) e
     order by (e->>'starts_at')::timestamptz
  loop
    if v_prev_end is not null then
      if it.starts_at < v_prev_end then
        raise exception 'Os serviços não podem ficar no mesmo horário';
      end if;
      if it.starts_at - v_prev_end > interval '2 hours' then
        raise exception 'Intervalo grande demais entre um serviço e outro. Escolha outra opção.';
      end if;
    end if;

    v_appt := public._insert_appointment(it.professional_id, it.service_id, it.starts_at, v_client.id, 'client');

    if v_day is null then v_day := (v_appt.starts_at at time zone v_tz)::date;
    elsif (v_appt.starts_at at time zone v_tz)::date <> v_day then
      raise exception 'Todos os serviços precisam ser no mesmo dia';
    end if;

    -- período com sinal: o combo não segura vários horários sem pagamento
    if coalesce(public.deposit_required(v_salon, v_appt.starts_at, v_appt.price_cents), 0) > 0 then
      raise exception 'Nesta data o salão pede sinal para confirmar. Agende um serviço por vez.';
    end if;

    update public.appointments set group_id = v_group where id = v_appt.id;
    v_tokens := v_tokens || v_appt.manage_token;
    v_prev_end := v_appt.ends_at;
  end loop;

  return v_tokens;
end $$;

revoke all on function public.book_combo_as_guest(jsonb, text, text) from public;
grant execute on function public.book_combo_as_guest(jsonb, text, text) to anon, authenticated;

-- Todos os horários da mesma visita (combo) + orientações de preparo.
-- Quem tem o link de um horário vê os outros da mesma visita.
create or replace function public.visit_by_token(p_token uuid)
returns table (
  manage_token uuid, status text, starts_at timestamptz, ends_at timestamptz,
  service_name text, professional_name text, prep_notes text, prep_confirm boolean
)
language sql stable security definer set search_path = public as $$
  with me as (select id, group_id from public.appointments where manage_token = p_token)
  select a.manage_token, a.status::text, a.starts_at, a.ends_at,
         s.name, p.name, s.prep_notes, s.prep_confirm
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
-- 3. Carteira de preferências do cliente
-- ---------------------------------------------------------------------
alter table public.clients
  add column if not exists pref_drink       text,
  add column if not exists pref_talk        text,
  add column if not exists pref_ac          text,
  add column if not exists allergies        text,
  add column if not exists sensitivities    text,
  add column if not exists prefs_updated_at timestamptz;
do $$ begin
  alter table public.clients add constraint clients_pref_drink_ok
    check (pref_drink in ('cafe', 'cha', 'agua', 'refrigerante', 'nada'));
  alter table public.clients add constraint clients_pref_talk_ok
    check (pref_talk in ('conversa', 'silencio', 'tanto_faz'));
  alter table public.clients add constraint clients_pref_ac_ok
    check (pref_ac in ('forte', 'fraco', 'desligado'));
  alter table public.clients add constraint clients_prefs_len
    check (char_length(allergies) <= 300 and char_length(sensitivities) <= 300);
exception when duplicate_object then null; end $$;

-- O próprio cliente (com conta) salva as preferências; valem em todos os salões dele.
create or replace function public.set_my_preferences(
  p_drink text, p_talk text, p_ac text, p_allergies text, p_sensitivities text
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  if auth.uid() is null then return 0; end if;
  update public.clients
     set pref_drink = nullif(p_drink, ''),
         pref_talk = nullif(p_talk, ''),
         pref_ac = nullif(p_ac, ''),
         allergies = left(nullif(trim(coalesce(p_allergies, '')), ''), 300),
         sensitivities = left(nullif(trim(coalesce(p_sensitivities, '')), ''), 300),
         prefs_updated_at = now()
   where user_id = auth.uid();
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.set_my_preferences(text, text, text, text, text) from public, anon;
grant execute on function public.set_my_preferences(text, text, text, text, text) to authenticated;

-- Cadastro ligado a uma conta pela primeira vez: copia as preferências salvas no perfil,
-- sem apagar o que o salão já anotou.
create or replace function public.client_prefs_from_account() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p jsonb;
begin
  if new.user_id is not null and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id) then
    select u.raw_user_meta_data->'prefs' into p from auth.users u where u.id = new.user_id;
    if p is not null and jsonb_typeof(p) = 'object' then
      new.pref_drink := coalesce(new.pref_drink, nullif(p->>'drink', ''));
      new.pref_talk := coalesce(new.pref_talk, nullif(p->>'talk', ''));
      new.pref_ac := coalesce(new.pref_ac, nullif(p->>'ac', ''));
      new.allergies := coalesce(new.allergies, left(nullif(p->>'allergies', ''), 300));
      new.sensitivities := coalesce(new.sensitivities, left(nullif(p->>'sensitivities', ''), 300));
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.client_prefs_from_account() from public, anon, authenticated;

drop trigger if exists clients_prefs_from_account on public.clients;
create trigger clients_prefs_from_account
  before insert or update of user_id on public.clients
  for each row execute function public.client_prefs_from_account();
