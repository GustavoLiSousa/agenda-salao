-- Relatório diário de falhas por e-mail ao administrador.
-- O servidor do app (com o segredo) lê as falhas abertas, os problemas e as
-- sugestões em aberto, sem e-mail nem telefone de quem abriu.
create or replace function public.server_fix_report(p_secret text)
returns jsonb language plpgsql security definer set search_path = public, private as $$
declare v jsonb;
begin
  perform private.check_push_secret(p_secret);
  select jsonb_build_object(
    'errors', coalesce((select jsonb_agg(to_jsonb(e) - 'user_id' order by e.occurrences desc)
                          from (select * from public.app_errors where resolved_at is null
                                order by occurrences desc limit 60) e), '[]'::jsonb),
    'tickets', coalesce((select jsonb_agg(to_jsonb(t) - 'author_email' - 'user_id' order by t.created_at)
                           from (select * from public.support_tickets
                                  where (kind = 'problema' and status in ('aberto', 'em_andamento'))
                                     or (kind = 'ideia' and status in ('aberto', 'em_avaliacao', 'planejada'))
                                  order by created_at limit 80) t), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at)
                            from public.support_messages m
                           where m.author <> 'sistema' and m.ticket_id in (
                             select id from public.support_tickets
                              where (kind = 'problema' and status in ('aberto', 'em_andamento'))
                                 or (kind = 'ideia' and status in ('aberto', 'em_avaliacao', 'planejada')))), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke execute on function public.server_fix_report(text) from public;
grant execute on function public.server_fix_report(text) to anon, authenticated;
