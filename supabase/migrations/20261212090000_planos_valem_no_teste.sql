-- Planos passam a valer de verdade (12/12).
-- 1) Salão em TESTE com plano escolhido usa só o que o plano libera (+ extras).
--    Só o salão sem plano escolhido continua com tudo liberado.
-- 2) As automações (lembretes, lista de espera, retorno, pesquisa, abandonado)
--    só rodam se o plano do salão tiver o recurso.
-- 3) A página do cliente pode perguntar se o salão tem um recurso
--    (lista de espera, vários serviços no mesmo dia).
-- Pode rodar mais de uma vez.

create or replace function public.salon_features(p_salon uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case
    when l.salon_id is null or l.plan_key is null then null
    else coalesce(p.features, '{}') || coalesce(l.extra_features, '{}')
  end
  from (select p_salon as id) x
  left join public.salon_licenses l on l.salon_id = x.id
  left join public.plans p on p.key = l.plan_key;
$$;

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
    (l.plan_key is null),
    coalesce(p.features, '{}') || coalesce(l.extra_features, '{}'),
    case when l.plan_key is null then null else p.max_professionals end
  from (select p_salon as id) x
  left join public.salon_licenses l on l.salon_id = x.id
  left join public.plans p on p.key = l.plan_key;
end $$;

create or replace function public.salon_plan_limit(p_salon uuid) returns table (max_professionals int)
language sql stable security definer set search_path = public as $$
  select case when l.plan_key is null then null else p.max_professionals end
  from public.salon_licenses l left join public.plans p on p.key = l.plan_key
  where l.salon_id = p_salon;
$$;
revoke execute on function public.salon_plan_limit(uuid) from public, anon, authenticated;

-- Página do cliente (com ou sem conta): "o salão tem lista de espera?" etc.
grant execute on function public.salon_has_feature(uuid, text) to anon, authenticated;

-- Automações respeitam o plano. Troca só as condições, mantendo o resto das
-- funções como estão hoje no banco.
do $do$
declare
  v text;
begin
  -- relógio das automações
  v := pg_get_functiondef('private.run_automations()'::regprocedure);
  if position('salon_has_feature' in v) = 0 then
    v := replace(v, 'and s.auto_reminders', 'and s.auto_reminders and public.salon_has_feature(s.id, ''lembretes'')');
    v := replace(v, 'and s.auto_nps', 'and s.auto_nps and public.salon_has_feature(s.id, ''nps'')');
    v := replace(v, 'and s.auto_recovery', 'and s.auto_recovery and public.salon_has_feature(s.id, ''carrinho_abandonado'')');
    v := replace(v, 'and s.auto_return', 'and s.auto_return and public.salon_has_feature(s.id, ''campanhas_retorno'')');
    execute v;
  end if;

  -- cliente entra na lista de espera
  v := pg_get_functiondef('public.join_waitlist(uuid,uuid,uuid,date,text,text)'::regprocedure);
  if position('salon_has_feature' in v) = 0 then
    v := replace(v, 'if not s.auto_waitlist then',
                    'if not (s.auto_waitlist and public.salon_has_feature(s.id, ''lista_espera'')) then');
    execute v;
  end if;

  -- aviso automático para a lista quando alguém desmarca
  v := pg_get_functiondef('private.notify_waitlist(public.appointments)'::regprocedure);
  if position('salon_has_feature' in v) = 0 then
    v := replace(v, 'if not found or not s.auto_waitlist then',
                    'if not found or not (s.auto_waitlist and public.salon_has_feature(s.id, ''lista_espera'')) then');
    execute v;
  end if;
end $do$;
