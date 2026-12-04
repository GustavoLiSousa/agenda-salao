-- =====================================================================
-- Correção: contas diferentes no mesmo celular "herdavam" o cadastro de
-- cliente de outra pessoa (WhatsApp, preferências e nome nas avaliações).
--
-- Causa: o aparelho guardava os links dos agendamentos feitos nele e, ao
-- entrar com outra conta, claim_appointment passava o cadastro para a conta
-- nova mesmo quando ele já pertencia a alguém.
--
-- 1. claim_appointment só liga cadastro SEM dono e com o mesmo WhatsApp da conta.
-- 2. Avaliação guarda o nome de quem escreveu, no momento em que escreveu.
-- 3. Reparo: desfaz as ligações erradas que já existem.
-- =====================================================================

-- 1. Ligação conta -> cadastro do cliente ------------------------------
create or replace function public.claim_appointment(p_token uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_client public.clients;
  v_phone text;
begin
  if auth.uid() is null then return false; end if;
  select c.* into v_client
    from public.appointments a join public.clients c on c.id = a.client_id
   where a.manage_token = p_token;
  if not found then return false; end if;
  if v_client.user_id = auth.uid() then return true; end if;
  -- já é de outra conta: nunca passa para esta
  if v_client.user_id is not null then return false; end if;
  -- conta com WhatsApp: só liga o cadastro do mesmo número
  select regexp_replace(coalesce(u.raw_user_meta_data->>'phone', ''), '\D', '', 'g')
    into v_phone from auth.users u where u.id = auth.uid();
  v_phone := regexp_replace(coalesce(v_phone, ''), '^55(?=[0-9]{10,11}$)', '');
  if v_phone ~ '^[1-9]{2}[0-9]{8,9}$' and v_client.phone <> ('55' || v_phone) then
    return false;
  end if;
  update public.clients set user_id = auth.uid() where id = v_client.id and user_id is null;
  return true;
end $$;
revoke execute on function public.claim_appointment(uuid) from public, anon;
grant execute on function public.claim_appointment(uuid) to authenticated;

-- 2. Nome de quem avaliou ------------------------------------------------
alter table public.reviews add column if not exists reviewer_name text;

create or replace function public.reviews_set_reviewer_name() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  if new.reviewer_name is null then
    -- quem está logado e é o dono do cadastro: o nome do perfil da conta
    select nullif(trim(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')), '')
      into v_name
      from public.clients c join auth.users u on u.id = c.user_id
     where c.id = new.client_id and c.user_id = auth.uid();
    if v_name is null then
      select nullif(trim(coalesce(c.name, '')), '') into v_name from public.clients c where c.id = new.client_id;
    end if;
    new.reviewer_name := left(v_name, 80);
  end if;
  return new;
end $$;
revoke execute on function public.reviews_set_reviewer_name() from public, anon, authenticated;

drop trigger if exists reviews_set_reviewer_name on public.reviews;
create trigger reviews_set_reviewer_name
  before insert on public.reviews
  for each row execute function public.reviews_set_reviewer_name();

-- avaliações antigas: o nome do cadastro do agendamento
update public.reviews r
   set reviewer_name = left(nullif(trim(coalesce(c.name, '')), ''), 80)
  from public.clients c
 where c.id = r.client_id and r.reviewer_name is null;

create or replace function public.salon_reviews(p_salon uuid, p_limit int default 20)
returns table (
  id uuid,
  salon_rating smallint,
  professional_rating smallint,
  comment text,
  reply text,
  created_at timestamptz,
  client_first_name text,
  professional_id uuid,
  professional_name text
)
language sql stable security definer set search_path = public as $$
  select r.id, r.salon_rating, r.professional_rating, r.comment, r.reply, r.created_at,
         nullif(split_part(trim(coalesce(r.reviewer_name, c.name, '')), ' ', 1), ''),
         p.id, p.name
    from public.reviews r
    join public.clients c on c.id = r.client_id
    join public.professionals p on p.id = r.professional_id
   where r.salon_id = p_salon and not r.hidden
   order by r.created_at desc
   limit least(greatest(p_limit, 1), 100);
$$;
grant execute on function public.salon_reviews(uuid, int) to anon, authenticated;

-- 3. Reparo: cadastro ligado a uma conta cujo WhatsApp é outro número -----
update public.clients c
   set user_id = null
  from auth.users u
 where u.id = c.user_id
   and regexp_replace(regexp_replace(coalesce(u.raw_user_meta_data->>'phone', ''), '\D', '', 'g'), '^55(?=[0-9]{10,11}$)', '') ~ '^[1-9]{2}[0-9]{8,9}$'
   and c.phone <> ('55' || regexp_replace(regexp_replace(coalesce(u.raw_user_meta_data->>'phone', ''), '\D', '', 'g'), '^55(?=[0-9]{10,11}$)', ''));
