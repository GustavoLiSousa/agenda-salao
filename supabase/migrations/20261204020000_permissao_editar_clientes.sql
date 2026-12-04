-- =====================================================================
-- Editar e excluir clientes pela gestão.
-- Dono (e o administrador da plataforma) sempre podem; o dono pode liberar
-- para o profissional com a permissão "clientes_editar".
-- Excluir apaga também o histórico do cliente NESTE salão (agendamentos,
-- avaliações, pacotes). A conta do cliente no app continua existindo.
-- =====================================================================
create or replace function public.delete_client(p_client uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_salon uuid;
begin
  select salon_id into v_salon from public.clients where id = p_client;
  if v_salon is null then raise exception 'Cliente não encontrado'; end if;
  if not (public.has_permission(v_salon, 'clientes_editar') or public.is_platform_admin()) then
    raise exception 'Você não tem permissão para excluir clientes. Peça ao dono do salão.';
  end if;
  delete from public.appointments where client_id = p_client;
  delete from public.client_packages where client_id = p_client;
  delete from public.clients where id = p_client;
end $$;
revoke execute on function public.delete_client(uuid) from public, anon;
grant execute on function public.delete_client(uuid) to authenticated;
