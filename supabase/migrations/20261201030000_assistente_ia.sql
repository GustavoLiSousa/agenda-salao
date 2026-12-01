-- Assistente de IA do salão
--
-- O cliente recebe pelo WhatsApp o link /<salao>/assistente, entra na conta e
-- conversa com a IA do salão para escolher serviço, ver horários livres,
-- conferir os próprios horários e marcar. A IA só lê o que o cliente já
-- veria no app; o agendamento é confirmado pelo próprio cliente num botão.
--
-- Este arquivo guarda quantas mensagens cada cliente mandou por dia em cada
-- salão. Serve de limite (contra abuso e custo) e de número para o
-- administrador acompanhar o uso. Só cria coisas novas e pode rodar mais de
-- uma vez sem problema.

create table if not exists public.assistant_usage (
  salon_id uuid not null references public.salons(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default current_date,
  messages int not null default 0,
  primary key (salon_id, user_id, day)
);

-- Ninguém lê nem grava direto: só pelas funções abaixo.
alter table public.assistant_usage enable row level security;

-- Conta uma mensagem e diz se ainda está dentro do limite do dia.
create or replace function public.assistant_tick(p_salon uuid, p_limit int default 40)
returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare
  v_count int;
begin
  if auth.uid() is null then return false; end if;
  insert into public.assistant_usage (salon_id, user_id, day, messages)
       values (p_salon, auth.uid(), current_date, 1)
  on conflict (salon_id, user_id, day)
    do update set messages = public.assistant_usage.messages + 1
  returning messages into v_count;
  return v_count <= least(greatest(p_limit, 1), 200);
end $$;

revoke execute on function public.assistant_tick(uuid, int) from public, anon;
grant execute on function public.assistant_tick(uuid, int) to authenticated;

-- Uso do assistente por salão (só o dono do salão ou o administrador da plataforma).
create or replace function public.assistant_usage_summary(p_salon uuid, p_days int default 30)
returns table (day date, people int, messages int)
language sql stable security definer set search_path = public as $$
  select u.day, count(distinct u.user_id)::int, sum(u.messages)::int
    from public.assistant_usage u
   where u.salon_id = p_salon
     and u.day >= current_date - greatest(p_days, 1)
     and (public.is_salon_owner(p_salon)
          or public.is_platform_admin())
   group by u.day
   order by u.day desc;
$$;

revoke execute on function public.assistant_usage_summary(uuid, int) from public, anon;
grant execute on function public.assistant_usage_summary(uuid, int) to authenticated;
