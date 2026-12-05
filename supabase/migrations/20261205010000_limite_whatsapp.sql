-- =====================================================================
-- WhatsApp em duas modalidades
--  1) Atendente de IA: responde quem chamou o salão (janela de 24h, sem
--     custo de modelo na Meta). Não passa pela fila e não conta no limite.
--  2) Disparos do salão (lembretes, vaga, pesquisa, retorno, abandonado):
--     cobrados na conta Meta do próprio salão. Têm limite mensal definido
--     pelo dono (padrão 300). Ao chegar no limite, o WhatsApp para e o
--     cliente com o app continua recebendo pela notificação no celular.
-- =====================================================================

alter table public.salons
  add column if not exists wa_monthly_limit integer not null default 300;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'salons_wa_monthly_limit_check') then
    alter table public.salons add constraint salons_wa_monthly_limit_check
      check (wa_monthly_limit between 0 and 100000);
  end if;
end $$;

-- promoção (agendamento abandonado) só quando o salão ligar: vale para salões novos
alter table public.salons alter column auto_recovery set default false;

create index if not exists message_outbox_salon_month_idx
  on public.message_outbox (salon_id, created_at) where status in ('sent', 'sending');

-- aviso ao dono quando o limite do mês chega (uma vez por mês)
create table if not exists private.wa_limit_alerts (
  salon_id uuid not null references public.salons(id) on delete cascade,
  month    date not null,
  primary key (salon_id, month)
);

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'novo', 'desmarcado', 'remarcado', 'teste', 'lembrete', 'vaga', 'retorno', 'avaliacao', 'carrinho',
  'nota_baixa', 'pacote', 'falha', 'suporte', 'limite_whatsapp'
));

-- início do mês no horário de Brasília
create or replace function private.wa_month_start()
returns timestamptz language sql stable as $$
  select date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
$$;

create or replace function public.server_whatsapp_outbox(p_secret text)
returns table (id bigint, salon_id uuid, salon_name text, phone text, body text, link_path text, kind text,
               provider text, config jsonb)
language plpgsql security definer set search_path = public, private as $$
declare
  v_start timestamptz := private.wa_month_start();
begin
  perform private.check_push_secret(p_secret);

  -- o que passaria do limite do mês não sai pelo WhatsApp (o push do app já foi criado junto)
  with used as (
    select y.salon_id, count(*) as n
      from public.message_outbox y
     where y.status in ('sent', 'sending') and y.kind <> 'teste' and y.created_at >= v_start
     group by y.salon_id
  ), queue as (
    select x.id, x.salon_id,
           row_number() over (partition by x.salon_id order by x.id) as rn
      from public.message_outbox x
     where x.status = 'pending' and x.kind <> 'teste'
  ), over as (
    update public.message_outbox m
       set status = 'skipped',
           error = 'Limite mensal de WhatsApp atingido: o cliente com o app recebeu pela notificação'
      from queue q
      join public.salons s on s.id = q.salon_id
      left join used u on u.salon_id = q.salon_id
     where m.id = q.id and coalesce(u.n, 0) + q.rn > s.wa_monthly_limit
    returning m.salon_id
  ), alerted as (
    insert into private.wa_limit_alerts (salon_id, month)
    select distinct o.salon_id, v_start::date from over o
    on conflict do nothing
    returning private.wa_limit_alerts.salon_id
  )
  insert into public.notifications (user_id, salon_id, kind, title, body, url)
  select m.user_id, a.salon_id, 'limite_whatsapp',
         'Limite de WhatsApp do mês atingido',
         'Os avisos automáticos deste mês passaram a ir só pelo app (notificação no celular). '
           || 'Para voltar a mandar pelo WhatsApp, aumente o limite em Automações.',
         '/painel/automacoes'
    from alerted a
    join public.salon_members m on m.salon_id = a.salon_id and m.role = 'owner';

  return query
    with taken as (
      update public.message_outbox m set status = 'sending', attempts = m.attempts + 1
       where m.id in (select x.id from public.message_outbox x
                       where x.status = 'pending' order by x.id limit 50 for update skip locked)
      returning m.id, m.salon_id, m.phone, m.body, m.link_path, m.kind
    )
    select t.id, t.salon_id, s.name, t.phone, t.body, t.link_path, t.kind, w.provider, w.config
      from taken t
      join public.salons s on s.id = t.salon_id
      left join private.salon_whatsapp w on w.salon_id = t.salon_id;
end $$;

-- painel: quantos disparos saíram no mês, por categoria da Meta
create or replace function public.whatsapp_usage(p_salon uuid)
returns table (monthly_limit integer, used integer, utility integer, marketing integer, skipped integer, official boolean)
language plpgsql stable security definer set search_path = public, private as $$
declare
  v_start timestamptz := private.wa_month_start();
begin
  if not public.is_salon_owner(p_salon) then return; end if;
  return query
    select s.wa_monthly_limit,
           count(*) filter (where m.status in ('sent', 'sending'))::int,
           count(*) filter (where m.status in ('sent', 'sending') and m.kind not in ('retorno', 'carrinho'))::int,
           count(*) filter (where m.status in ('sent', 'sending') and m.kind in ('retorno', 'carrinho'))::int,
           count(*) filter (where m.status = 'skipped' and m.error like 'Limite mensal%')::int,
           exists (select 1 from private.salon_whatsapp w where w.salon_id = p_salon and w.provider = 'meta')
      from public.salons s
      left join public.message_outbox m
        on m.salon_id = s.id and m.kind <> 'teste' and m.created_at >= v_start
     where s.id = p_salon
     group by s.wa_monthly_limit;
end $$;

revoke all on function private.wa_month_start() from public;
grant execute on function public.server_whatsapp_outbox(text) to anon, authenticated;
revoke execute on function public.whatsapp_usage(uuid) from public, anon;
grant execute on function public.whatsapp_usage(uuid) to authenticated;
