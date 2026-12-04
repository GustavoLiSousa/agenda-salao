-- Fase 6: alerta imediato ao administrador da plataforma.
-- Falha nova (que ainda não estava aberta) ou chamado/ideia novo:
--   1. aviso no painel e no celular (push) de cada administrador;
--   2. linha na fila admin_alerts, que o servidor do app manda por e-mail
--      e WhatsApp (variáveis ADMIN_ALERT_EMAIL / ADMIN_ALERT_WHATSAPP).

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'novo', 'desmarcado', 'remarcado', 'teste',
  'lembrete', 'vaga', 'retorno', 'avaliacao', 'carrinho', 'nota_baixa', 'pacote',
  'falha', 'suporte'));

create table if not exists public.admin_alerts (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('falha', 'problema', 'ideia')),
  title text not null,
  body text not null,
  url text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists admin_alerts_pending on public.admin_alerts (id) where sent_at is null;
alter table public.admin_alerts enable row level security;
drop policy if exists "admin ve alertas" on public.admin_alerts;
create policy "admin ve alertas" on public.admin_alerts for select to authenticated using (public.is_platform_admin());

create or replace function private.alert_admins(p_kind text, p_title text, p_body text, p_url text)
returns void language plpgsql security definer set search_path = public, private as $$
begin
  -- trava contra enxurrada: no máximo 30 alertas por hora
  if (select count(*) from public.admin_alerts where created_at > now() - interval '1 hour') >= 30 then return; end if;
  insert into public.admin_alerts (kind, title, body, url) values (p_kind, left(p_title, 120), left(p_body, 600), p_url);
  insert into public.notifications (user_id, salon_id, kind, title, body, url)
  select a.user_id, null, case when p_kind = 'falha' then 'falha' else 'suporte' end,
         left(p_title, 120), left(p_body, 300), p_url
    from public.platform_admins a;
end $$;
revoke all on function private.alert_admins(text, text, text, text) from public;

create or replace function private.app_error_alert_trigger()
returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  begin
    perform private.alert_admins('falha',
      case when new.source = 'servidor' then '⚠️ Falha nova no servidor' else '⚠️ Falha nova no app' end,
      left(new.message, 300) || coalesce(' · página ' || new.path, ''),
      '/admin/falhas');
  exception when others then
    raise warning 'alerta de falha % não saiu: %', new.id, sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists app_errors_alert on public.app_errors;
create trigger app_errors_alert after insert on public.app_errors
  for each row execute function private.app_error_alert_trigger();

create or replace function private.support_ticket_alert_trigger()
returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  begin
    perform private.alert_admins(new.kind,
      case when new.kind = 'ideia' then '💡 Nova sugestão: ' else '🆘 Novo chamado: ' end || new.title,
      coalesce(new.author_name, 'Alguém') || coalesce(' (' || new.author_role || ')', '')
        || coalesce(' · ' || new.salon_name, ''),
      '/admin/suporte/' || new.id);
  exception when others then
    raise warning 'alerta do chamado % não saiu: %', new.id, sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists support_tickets_alert on public.support_tickets;
create trigger support_tickets_alert after insert on public.support_tickets
  for each row execute function private.support_ticket_alert_trigger();

-- O servidor do app pega os alertas que faltam mandar por e-mail/WhatsApp.
create or replace function public.server_admin_alerts(p_secret text)
returns table (id bigint, kind text, title text, body text, url text, created_at timestamptz)
language plpgsql security definer set search_path = public, private as $$
begin
  perform private.check_push_secret(p_secret);
  return query
    update public.admin_alerts a set sent_at = now()
     where a.id in (select x.id from public.admin_alerts x where x.sent_at is null
                     order by x.id limit 20 for update skip locked)
    returning a.id, a.kind, a.title, a.body, a.url, a.created_at;
end $$;
revoke execute on function public.server_admin_alerts(text) from public;
grant execute on function public.server_admin_alerts(text) to anon, authenticated;
