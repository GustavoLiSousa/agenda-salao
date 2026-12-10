-- =====================================================================
-- Agendar sem login (opção de cada salão)
--
-- O dono escolhe em Ajustes se o cliente precisa criar conta para agendar
-- (como hoje, o padrão) ou se pode agendar só com nome e WhatsApp.
--
-- Segurança:
--   * As funções novas só aceitam chamadas do servidor do app (segredo
--     PUSH_SERVER_SECRET, o mesmo dos avisos). Assim ninguém agenda sem
--     login chamando o banco direto e pulando o anti-robô do site.
--   * Elas recusam se o salão não ligou a opção.
--   * Limite de horários em aberto por número (o dono escolhe de 1 a 3),
--     além do limite que já existe de 30 agendamentos a cada 10 minutos.
--   * O cadastro no salão é o mesmo número de WhatsApp: o histórico de quem
--     agenda sem conta fica junto do de quem já agendou com o mesmo número.
--     A conta de login NÃO é ligada pelo número (só pelo link do agendamento).
-- =====================================================================

alter table public.salons
  add column if not exists guest_booking boolean not null default false;
alter table public.salons
  add column if not exists guest_max_open smallint not null default 2;
do $$ begin
  alter table public.salons
    add constraint salons_guest_max_open_check check (guest_max_open between 1 and 3);
exception when duplicate_object then null; end $$;

-- Confere a opção do salão e o limite do número antes de marcar.
create or replace function private.guest_booking_check(p_salon uuid, p_phone text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_on boolean;
  v_max int;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_open int;
begin
  select guest_booking, guest_max_open into v_on, v_max from public.salons where id = p_salon;
  if not coalesce(v_on, false) then
    raise exception 'Este salão pede que você entre na sua conta para agendar.';
  end if;
  if v_phone !~ '^55' then v_phone := '55' || v_phone; end if;
  select count(distinct coalesce(a.group_id, a.id)) into v_open
    from public.appointments a
    join public.clients c on c.id = a.client_id
   where c.salon_id = p_salon and c.phone = v_phone
     and a.status = 'confirmed' and a.starts_at > now()
     and not (a.payment_status is not distinct from 'pending' and a.hold_expires_at < now());
  if v_open >= coalesce(v_max, 2) then
    raise exception 'Este WhatsApp já tem % horário(s) marcado(s) neste salão. Para marcar mais, fale com o salão ou crie sua conta.', v_open;
  end if;
end $$;
revoke all on function private.guest_booking_check(uuid, text) from public, anon, authenticated;

-- Um serviço, sem login (só o servidor do app chama).
create or replace function public.book_without_login(
  p_secret text,
  p_professional uuid,
  p_service uuid,
  p_starts_at timestamptz,
  p_name text,
  p_phone text
) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  v_salon uuid;
begin
  perform private.check_push_secret(p_secret);
  select salon_id into v_salon from public.professionals where id = p_professional;
  if v_salon is null then raise exception 'Profissional não encontrado'; end if;
  perform private.guest_booking_check(v_salon, p_phone);
  return public.book_as_guest(p_professional, p_service, p_starts_at, p_name, p_phone);
end $$;
revoke all on function public.book_without_login(text, uuid, uuid, timestamptz, text, text) from public;
grant execute on function public.book_without_login(text, uuid, uuid, timestamptz, text, text) to anon, authenticated;

-- Vários serviços no mesmo dia (combo), sem login.
create or replace function public.book_combo_without_login(
  p_secret text,
  p_items jsonb,
  p_name text,
  p_phone text
) returns uuid[]
language plpgsql security definer set search_path = public, private as $$
declare
  v_salon uuid;
begin
  perform private.check_push_secret(p_secret);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Escolha os serviços';
  end if;
  select p.salon_id into v_salon from public.professionals p
   where p.id = (p_items->0->>'professional_id')::uuid;
  if v_salon is null then raise exception 'Profissional não encontrado'; end if;
  perform private.guest_booking_check(v_salon, p_phone);
  -- book_combo_as_guest já confere que todos são do mesmo salão
  return public.book_combo_as_guest(p_items, p_name, p_phone);
end $$;
revoke all on function public.book_combo_without_login(text, jsonb, text, text) from public;
grant execute on function public.book_combo_without_login(text, jsonb, text, text) to anon, authenticated;

-- O combo direto passa a exigir login também (igual ao agendamento simples
-- desde agendar_so_com_login.sql). Sem login, só pelas funções acima.
revoke execute on function public.book_combo_as_guest(jsonb, text, text) from public, anon;
grant execute on function public.book_combo_as_guest(jsonb, text, text) to authenticated;
