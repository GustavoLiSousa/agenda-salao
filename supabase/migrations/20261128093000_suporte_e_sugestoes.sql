-- =====================================================================
-- Suporte e sugestões
--
-- Qualquer pessoa com login (dono, profissional ou cliente) abre um
-- chamado para relatar um problema ou manda uma ideia. O administrador
-- da plataforma responde dentro do chamado. Quem abriu vê a resposta e
-- confirma se foi resolvido (ou diz que não resolveu, e o chamado volta).
--
-- Tudo que grava passa por funções (security definer) que conferem quem
-- está pedindo. As tabelas só deixam LER: o dono do chamado vê o dele,
-- o administrador vê todos.
-- Só cria coisas novas: pode rodar mais de uma vez sem problema.
-- =====================================================================

-- "suporte" passa a ser endereço do site (não pode virar link de salão)
do $$
begin
  if not exists (select 1 from public.salons where slug = 'suporte') then
    alter table public.salons drop constraint if exists salons_slug_not_reserved;
    alter table public.salons add constraint salons_slug_not_reserved
      check (slug not in ('entrar', 'sair', 'painel', 'auth', 'api', 'admin', 'app', 'minha-conta', 'suporte'));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table if not exists public.support_tickets (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('problema', 'ideia')),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- fotografia de quem abriu (para o administrador ler sem consultar outras tabelas)
  author_name text,
  author_email text,
  author_role text,
  salon_id uuid references public.salons(id) on delete set null,
  salon_name text,
  page text check (page is null or length(page) <= 300),
  title text not null check (length(title) between 3 and 120),
  -- problema: aberto, em_andamento, corrigido, resolvido, fechado
  -- ideia:    aberto, em_avaliacao, planejada, feita, recusada
  status text not null default 'aberto' check (status in (
    'aberto', 'em_andamento', 'corrigido', 'resolvido', 'fechado',
    'em_avaliacao', 'planejada', 'feita', 'recusada')),
  rating smallint check (rating is null or rating between 1 and 5),
  last_author text not null default 'usuario' check (last_author in ('usuario', 'admin')),
  last_message_at timestamptz not null default now(),
  user_seen_at timestamptz not null default now(),
  admin_seen_at timestamptz,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists support_tickets_user on public.support_tickets (user_id, last_message_at desc);
create index if not exists support_tickets_recent on public.support_tickets (last_message_at desc);
alter table public.support_tickets enable row level security;
drop policy if exists "ve os proprios chamados" on public.support_tickets;
create policy "ve os proprios chamados" on public.support_tickets for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());

create table if not exists public.support_messages (
  id bigint generated always as identity primary key,
  ticket_id bigint not null references public.support_tickets(id) on delete cascade,
  author text not null check (author in ('usuario', 'admin', 'sistema')),
  author_name text,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_ticket on public.support_messages (ticket_id, created_at);
alter table public.support_messages enable row level security;
drop policy if exists "ve mensagens dos proprios chamados" on public.support_messages;
create policy "ve mensagens dos proprios chamados" on public.support_messages for select to authenticated
  using (exists (
    select 1 from public.support_tickets t
    where t.id = ticket_id and (t.user_id = auth.uid() or public.is_platform_admin())
  ));

-- ---------------------------------------------------------------------
-- Abrir chamado ou mandar ideia
-- ---------------------------------------------------------------------
create or replace function public.support_open(
  p_kind text, p_title text, p_body text, p_salon uuid default null, p_page text default null
) returns bigint language plpgsql security definer set search_path = public, auth as $$
declare
  v_uid uuid := auth.uid();
  v_title text := trim(coalesce(p_title, ''));
  v_body text := trim(coalesce(p_body, ''));
  v_name text;
  v_email text;
  v_role text;
  v_salon uuid;
  v_salon_name text;
  v_id bigint;
begin
  if v_uid is null then raise exception 'Entre na sua conta para falar com o suporte.'; end if;
  if p_kind not in ('problema', 'ideia') then raise exception 'Tipo inválido.'; end if;
  if length(v_title) < 3 then raise exception 'Escreva um título com pelo menos 3 letras.'; end if;
  if length(v_title) > 120 then raise exception 'O título pode ter até 120 letras.'; end if;
  if length(v_body) < 5 then raise exception 'Conte um pouco mais (pelo menos 5 letras).'; end if;
  if length(v_body) > 4000 then raise exception 'O texto pode ter até 4000 letras.'; end if;
  -- trava contra enxurrada: no máximo 10 por hora por pessoa
  if (select count(*) from public.support_tickets where user_id = v_uid and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Você já abriu muitos chamados na última hora. Tente de novo mais tarde.';
  end if;

  select coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), nullif(u.raw_user_meta_data->>'name', '')), u.email
    into v_name, v_email from auth.users u where u.id = v_uid;

  -- o salão só vale se a pessoa faz parte dele
  if p_salon is not null then
    select s.id, s.name into v_salon, v_salon_name
      from public.salon_members m join public.salons s on s.id = m.salon_id
     where m.user_id = v_uid and m.salon_id = p_salon;
  end if;

  v_role := case
    when public.is_platform_admin() then 'Administrador'
    when exists (select 1 from public.salon_members where user_id = v_uid and role = 'owner') then 'Proprietário'
    when exists (select 1 from public.salon_members where user_id = v_uid and role = 'professional') then 'Profissional'
    else 'Cliente' end;

  insert into public.support_tickets (kind, user_id, author_name, author_email, author_role, salon_id, salon_name, page, title)
  values (p_kind, v_uid, v_name, v_email, v_role, v_salon, v_salon_name, nullif(left(trim(coalesce(p_page, '')), 300), ''), v_title)
  returning id into v_id;

  insert into public.support_messages (ticket_id, author, author_name, body)
  values (v_id, 'usuario', coalesce(v_name, v_email), v_body);
  return v_id;
end $$;
revoke execute on function public.support_open(text, text, text, uuid, text) from public, anon;
grant execute on function public.support_open(text, text, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Responder (quem abriu ou o administrador)
-- ---------------------------------------------------------------------
create or replace function public.support_reply(p_ticket bigint, p_body text)
returns void language plpgsql security definer set search_path = public, auth as $$
declare
  t public.support_tickets;
  v_body text := trim(coalesce(p_body, ''));
  v_admin boolean := public.is_platform_admin();
  v_owner boolean;
  v_name text;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
  if length(v_body) < 1 then raise exception 'Escreva a mensagem.'; end if;
  if length(v_body) > 4000 then raise exception 'A mensagem pode ter até 4000 letras.'; end if;
  select * into t from public.support_tickets where id = p_ticket for update;
  if not found then raise exception 'Chamado não encontrado.'; end if;
  v_owner := t.user_id = auth.uid();
  if not v_owner and not v_admin then raise exception 'Chamado não encontrado.'; end if;
  -- trava contra enxurrada: no máximo 30 mensagens por hora no mesmo chamado
  if (select count(*) from public.support_messages where ticket_id = p_ticket and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Muitas mensagens seguidas. Espere um pouco.';
  end if;

  select coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), u.email) into v_name from auth.users u where u.id = auth.uid();

  if v_owner then
    insert into public.support_messages (ticket_id, author, author_name, body) values (p_ticket, 'usuario', v_name, v_body);
    -- quem abriu voltou a falar num problema encerrado: reabre para o suporte ver
    update public.support_tickets set
      last_author = 'usuario', last_message_at = now(), user_seen_at = now(),
      status = case when kind = 'problema' and status in ('corrigido', 'resolvido', 'fechado') then 'aberto' else status end,
      closed_at = case when kind = 'problema' and status in ('corrigido', 'resolvido', 'fechado') then null else closed_at end
    where id = p_ticket;
  else
    insert into public.support_messages (ticket_id, author, author_name, body) values (p_ticket, 'admin', 'Suporte Agenda Salão', v_body);
    update public.support_tickets set
      last_author = 'admin', last_message_at = now(), admin_seen_at = now(),
      status = case when status = 'aberto' then (case when kind = 'problema' then 'em_andamento' else 'em_avaliacao' end) else status end
    where id = p_ticket;
  end if;
end $$;
revoke execute on function public.support_reply(bigint, text) from public, anon;
grant execute on function public.support_reply(bigint, text) to authenticated;

-- ---------------------------------------------------------------------
-- Administrador muda a situação (ex.: "corrigido" pede a confirmação de quem abriu)
-- ---------------------------------------------------------------------
create or replace function public.support_set_status(p_ticket bigint, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  t public.support_tickets;
  v_label text;
begin
  if not public.is_platform_admin() then raise exception 'Só o administrador da plataforma.'; end if;
  select * into t from public.support_tickets where id = p_ticket for update;
  if not found then raise exception 'Chamado não encontrado.'; end if;
  if t.status = p_status then return; end if;
  if t.kind = 'problema' and p_status not in ('aberto', 'em_andamento', 'corrigido', 'fechado') then
    raise exception 'Situação inválida para um problema.';
  end if;
  if t.kind = 'ideia' and p_status not in ('aberto', 'em_avaliacao', 'planejada', 'feita', 'recusada') then
    raise exception 'Situação inválida para uma ideia.';
  end if;
  v_label := case p_status
    when 'aberto' then 'Chamado reaberto.'
    when 'em_andamento' then 'O suporte está analisando.'
    when 'corrigido' then 'O suporte marcou como corrigido. Confira e confirme se resolveu.'
    when 'fechado' then 'O suporte encerrou o chamado.'
    when 'em_avaliacao' then 'Sua ideia está em avaliação.'
    when 'planejada' then 'Boa notícia: sua ideia entrou nos planos.'
    when 'feita' then 'Sua ideia já está no sistema. Obrigado!'
    when 'recusada' then 'Por enquanto essa ideia não vai entrar no sistema.'
  end;
  insert into public.support_messages (ticket_id, author, author_name, body) values (p_ticket, 'sistema', null, v_label);
  update public.support_tickets set
    status = p_status, last_author = 'admin', last_message_at = now(), admin_seen_at = now(),
    closed_at = case when p_status in ('fechado', 'feita', 'recusada') then now() else null end
  where id = p_ticket;
end $$;
revoke execute on function public.support_set_status(bigint, text) from public, anon;
grant execute on function public.support_set_status(bigint, text) to authenticated;

-- ---------------------------------------------------------------------
-- Retorno de quem abriu: "resolveu" (com nota de 1 a 5) ou "não resolveu"
-- ---------------------------------------------------------------------
create or replace function public.support_feedback(p_ticket bigint, p_solved boolean, p_rating int default null, p_comment text default null)
returns void language plpgsql security definer set search_path = public, auth as $$
declare
  t public.support_tickets;
  v_comment text := nullif(trim(coalesce(p_comment, '')), '');
  v_name text;
begin
  select * into t from public.support_tickets where id = p_ticket for update;
  if not found or t.user_id is distinct from auth.uid() then raise exception 'Chamado não encontrado.'; end if;
  if t.kind <> 'problema' then raise exception 'Só problemas pedem confirmação.'; end if;
  if t.status = 'resolvido' and p_solved then return; end if;
  if p_rating is not null and (p_rating < 1 or p_rating > 5) then raise exception 'Nota de 1 a 5.'; end if;
  if v_comment is not null and length(v_comment) > 4000 then raise exception 'O texto pode ter até 4000 letras.'; end if;
  if not p_solved and v_comment is null then raise exception 'Conte o que ainda não está funcionando.'; end if;

  select coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), u.email) into v_name from auth.users u where u.id = auth.uid();

  insert into public.support_messages (ticket_id, author, author_name, body) values (
    p_ticket, 'sistema', null,
    case when p_solved
      then 'Confirmado por quem abriu: resolvido.' || coalesce(' Nota ' || p_rating || ' de 5.', '')
      else 'Quem abriu disse que ainda não resolveu.' end);
  if v_comment is not null then
    insert into public.support_messages (ticket_id, author, author_name, body) values (p_ticket, 'usuario', v_name, v_comment);
  end if;
  update public.support_tickets set
    status = case when p_solved then 'resolvido' else 'aberto' end,
    rating = case when p_solved then p_rating else rating end,
    closed_at = case when p_solved then now() else null end,
    last_author = 'usuario', last_message_at = now(), user_seen_at = now()
  where id = p_ticket;
end $$;
revoke execute on function public.support_feedback(bigint, boolean, int, text) from public, anon;
grant execute on function public.support_feedback(bigint, boolean, int, text) to authenticated;

-- ---------------------------------------------------------------------
-- Marca como lido (para o aviso de "resposta nova")
-- ---------------------------------------------------------------------
create or replace function public.support_mark_seen(p_ticket bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if public.is_platform_admin() then
    update public.support_tickets set admin_seen_at = now() where id = p_ticket;
  end if;
  update public.support_tickets set user_seen_at = now() where id = p_ticket and user_id = auth.uid();
end $$;
revoke execute on function public.support_mark_seen(bigint) from public, anon;
grant execute on function public.support_mark_seen(bigint) to authenticated;

-- ---------------------------------------------------------------------
-- Contagens para os avisos: respostas novas para mim e chamados esperando o suporte
-- ---------------------------------------------------------------------
create or replace function public.support_counts()
returns table (unread int, pending_admin int)
language sql stable security definer set search_path = public as $$
  select
    (select count(*)::int from public.support_tickets
      where user_id = auth.uid() and last_author = 'admin' and last_message_at > user_seen_at),
    case when public.is_platform_admin() then
      (select count(*)::int from public.support_tickets
        where last_author = 'usuario' and status not in ('resolvido', 'fechado', 'feita', 'recusada')
          and user_id is distinct from auth.uid())
    else 0 end;
$$;
revoke execute on function public.support_counts() from public, anon;
grant execute on function public.support_counts() to authenticated;
