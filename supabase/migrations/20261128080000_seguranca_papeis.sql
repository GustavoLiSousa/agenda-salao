-- Segurança por papel: cada um vê e mexe só no que o seu papel permite.
-- Parte 1 pode rodar antes do deploy. Parte 2 só depois que as páginas públicas usarem public_professionals().

-- =====================================================================
-- PARTE 1
-- =====================================================================

-- Agenda: o profissional sem "agenda_equipe" não lê a agenda dos colegas.
-- Dono, o próprio profissional e quem tem "agenda_equipe" já leem pelas políticas "gerencia".
drop policy if exists "equipe vê agenda; cliente vê os seus" on public.appointments;
drop policy if exists "cliente vê os seus agendamentos" on public.appointments;
create policy "cliente vê os seus agendamentos" on public.appointments for select
  using (exists (select 1 from public.clients c where c.id = appointments.client_id and c.user_id = auth.uid()));

-- Pagamentos (sinal/Pix): só dono ou quem tem "faturamento".
drop policy if exists "equipe vê pagamentos" on public.payments;
drop policy if exists "dono e faturamento veem pagamentos" on public.payments;
create policy "dono e faturamento veem pagamentos" on public.payments for select
  using (public.is_salon_owner(salon_id) or public.has_permission(salon_id, 'faturamento'));

-- Clientes: a equipe cadastra e edita; só o dono apaga.
drop policy if exists "equipe gerencia clientes" on public.clients;
drop policy if exists "equipe cadastra clientes" on public.clients;
drop policy if exists "equipe edita clientes" on public.clients;
drop policy if exists "dono apaga clientes" on public.clients;
create policy "equipe cadastra clientes" on public.clients for insert
  with check (public.is_salon_member(salon_id));
create policy "equipe edita clientes" on public.clients for update
  using (public.is_salon_member(salon_id)) with check (public.is_salon_member(salon_id));
create policy "dono apaga clientes" on public.clients for delete
  using (public.is_salon_owner(salon_id));

-- Desmarcar: pela equipe, só quem pode mexer naquele horário.
create or replace function public.cancel_appointment(p_appointment uuid, p_reason text default null)
returns public.appointments language plpgsql security definer set search_path = public as $$
declare
  a public.appointments;
  min_hours int;
  is_staff boolean;
begin
  select * into a from public.appointments where id = p_appointment;
  if not found then raise exception 'Agendamento não encontrado'; end if;

  is_staff := coalesce(public.is_salon_owner(a.salon_id)
    or public.my_professional_id(a.salon_id) = a.professional_id
    or public.has_permission(a.salon_id, 'agenda_equipe'), false);
  if not is_staff and not exists (
    select 1 from public.clients c where c.id = a.client_id and c.user_id = auth.uid()
  ) then
    raise exception 'Sem permissão';
  end if;
  if a.status <> 'confirmed' then raise exception 'Este agendamento não está ativo'; end if;

  select cancel_min_hours into min_hours from public.salons where id = a.salon_id;
  if not is_staff and a.starts_at - now() < make_interval(hours => min_hours) then
    raise exception 'Prazo para desmarcar pelo app acabou. Fale com o salão pelo WhatsApp.';
  end if;

  update public.appointments
     set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason
   where id = a.id
  returning * into a;
  return a;
end $$;

-- Vender pacote: só dono ou quem tem "pacotes".
create or replace function public.sell_package(
  p_client uuid, p_package uuid, p_price_cents integer default null, p_notes text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  pk public.packages;
  cl public.clients;
  v_id uuid;
begin
  select * into pk from public.packages where id = p_package;
  if not found then raise exception 'Pacote não encontrado'; end if;
  if not coalesce(public.is_salon_owner(pk.salon_id) or public.has_permission(pk.salon_id, 'pacotes'), false) then
    raise exception 'Sem permissão para vender pacotes';
  end if;
  select * into cl from public.clients where id = p_client and salon_id = pk.salon_id;
  if not found then raise exception 'Cliente não encontrado'; end if;
  if not exists (select 1 from public.package_items where package_id = pk.id) then
    raise exception 'Este pacote ainda não tem serviços';
  end if;
  if p_price_cents is not null and p_price_cents < 0 then raise exception 'Valor inválido'; end if;

  insert into public.client_packages (salon_id, client_id, package_id, name, price_cents, expires_at, notes, sold_by)
  values (pk.salon_id, cl.id, pk.id, pk.name, coalesce(p_price_cents, pk.price_cents),
          case when pk.validity_days is not null then now() + make_interval(days => pk.validity_days) end,
          nullif(trim(coalesce(p_notes, '')), ''), auth.uid())
  returning id into v_id;

  insert into public.client_package_items (client_package_id, service_id, quantity)
  select v_id, service_id, quantity from public.package_items where package_id = pk.id;

  return v_id;
end $$;

create or replace function public.handle_package_request(p_request uuid, p_accept boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  r public.package_requests;
  v_cp uuid;
begin
  select * into r from public.package_requests where id = p_request for update;
  if not found then raise exception 'Pedido não encontrado'; end if;
  if not coalesce(public.is_salon_owner(r.salon_id) or public.has_permission(r.salon_id, 'pacotes'), false) then
    raise exception 'Sem permissão para responder pedidos de pacote';
  end if;
  if r.status <> 'pending' then raise exception 'Este pedido já foi respondido'; end if;
  if p_accept then
    v_cp := public.sell_package(r.client_id, r.package_id, null, 'Pedido pelo app');
  end if;
  update public.package_requests
     set status = case when p_accept then 'sold' else 'declined' end,
         client_package_id = v_cp, handled_at = now(), handled_by = auth.uid()
   where id = r.id;
  return v_cp;
end $$;

-- Equipe pública do salão sem telefone nem conta de login.
create or replace function public.public_professionals(p_salon uuid)
returns table (
  id uuid, salon_id uuid, name text, photo_url text, bio text, active boolean, slot_step_min int,
  release_mode public.booking_release, release_days_ahead int, release_weekday smallint, release_time time,
  release_weeks_ahead smallint, sort_order int
) language sql stable security definer set search_path = public as $$
  select p.id, p.salon_id, p.name, p.photo_url, p.bio, p.active, p.slot_step_min,
    p.release_mode, p.release_days_ahead, p.release_weekday, p.release_time, p.release_weeks_ahead, p.sort_order
  from public.professionals p
  where p.salon_id = p_salon and p.active
  order by p.sort_order, p.name;
$$;
revoke execute on function public.public_professionals(uuid) from public;
grant execute on function public.public_professionals(uuid) to anon, authenticated;

-- Funções de gatilho não são chamáveis pela internet.
revoke execute on function public.audit_row() from public, anon, authenticated;
revoke execute on function public.create_salon_license() from public, anon, authenticated;
revoke execute on function public.client_avatar_from_account() from public, anon, authenticated;

-- Funções que exigem login: visitante sem login não chama.
revoke execute on function public.cancel_join_request(uuid) from public, anon;
revoke execute on function public.create_salon(text, text, text, text) from public, anon;
revoke execute on function public.handle_join_request(uuid, boolean, uuid, text[]) from public, anon;
revoke execute on function public.request_join_salon(uuid, text, text) from public, anon;
revoke execute on function public.team_access(uuid) from public, anon;
grant execute on function public.cancel_join_request(uuid) to authenticated;
grant execute on function public.create_salon(text, text, text, text) to authenticated;
grant execute on function public.handle_join_request(uuid, boolean, uuid, text[]) to authenticated;
grant execute on function public.request_join_salon(uuid, text, text) to authenticated;
grant execute on function public.team_access(uuid) to authenticated;

-- =====================================================================
-- PARTE 2 (depois do deploy): telefone e conta do profissional só para a equipe do salão
-- =====================================================================
drop policy if exists "profissionais ativos são públicos" on public.professionals;
drop policy if exists "equipe vê profissionais" on public.professionals;
create policy "equipe vê profissionais" on public.professionals for select
  using (public.is_salon_member(salon_id));
