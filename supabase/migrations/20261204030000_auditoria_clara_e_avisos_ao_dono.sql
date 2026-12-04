-- =====================================================================
-- Fase 5
-- 1. Auditoria mais clara: cada registro guarda os NOMES envolvidos
--    (cliente, serviço, profissional, pacote, produto) no momento da ação,
--    para o texto ficar completo mesmo se algo for apagado depois.
-- 2. Avisos ao dono: venda de pacote feita por profissional e toda avaliação
--    nova (o profissional avaliado também recebe a dele).
-- =====================================================================

-- 1. Auditoria ----------------------------------------------------------
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  r jsonb := coalesce(n, o);
  v_salon uuid;
  v_uid uuid := auth.uid();
  v_label text;
  v_kind text;
  v_details jsonb;
  v_names jsonb := '{}'::jsonb;
  v_txt text;
  k text;
  ch_before jsonb := '{}'::jsonb;
  ch_after jsonb := '{}'::jsonb;
begin
  -- descobre o salão da linha
  if tg_table_name = 'salons' then v_salon := (r->>'id')::uuid;
  elsif r ? 'salon_id' then v_salon := (r->>'salon_id')::uuid;
  elsif r ? 'professional_id' then select salon_id into v_salon from professionals where id = (r->>'professional_id')::uuid;
  elsif r ? 'client_package_id' then select salon_id into v_salon from client_packages where id = (r->>'client_package_id')::uuid;
  elsif r ? 'package_id' then select salon_id into v_salon from packages where id = (r->>'package_id')::uuid;
  end if;

  -- o que mudou (sem campos internos)
  n := n - array['manage_token', 'reminder_24h_at', 'reminder_2h_at', 'nps_sent_at']; o := o - array['manage_token', 'reminder_24h_at', 'reminder_2h_at', 'nps_sent_at'];
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(n) loop
      if (o->k) is distinct from (n->k) then
        ch_before := ch_before || jsonb_build_object(k, o->k);
        ch_after := ch_after || jsonb_build_object(k, n->k);
      end if;
    end loop;
    if ch_after = '{}'::jsonb then return null; end if;
    v_details := jsonb_build_object('antes', ch_before, 'depois', ch_after);
  elsif tg_op = 'INSERT' then v_details := jsonb_build_object('depois', n);
  else v_details := jsonb_build_object('antes', o);
  end if;

  -- nomes envolvidos (para o texto da auditoria ficar completo)
  begin
    if r ? 'client_id' and r->>'client_id' is not null then
      select coalesce(nullif(trim(name), ''), phone) into v_txt from clients where id = (r->>'client_id')::uuid;
      if v_txt is not null then v_names := v_names || jsonb_build_object('cliente', v_txt); end if;
    end if;
    if r ? 'client_package_id' and r->>'client_package_id' is not null then
      select cp.name, coalesce(nullif(trim(c.name), ''), c.phone)
        into v_txt, k
        from client_packages cp left join clients c on c.id = cp.client_id
       where cp.id = (r->>'client_package_id')::uuid;
      if v_txt is not null then v_names := v_names || jsonb_build_object('pacote', v_txt); end if;
      if k is not null and not v_names ? 'cliente' then v_names := v_names || jsonb_build_object('cliente', k); end if;
    end if;
    if r ? 'package_id' and r->>'package_id' is not null and not v_names ? 'pacote' then
      select name into v_txt from packages where id = (r->>'package_id')::uuid;
      if v_txt is not null then v_names := v_names || jsonb_build_object('pacote', v_txt); end if;
    end if;
    if r ? 'service_id' and r->>'service_id' is not null then
      select name into v_txt from services where id = (r->>'service_id')::uuid;
      if v_txt is not null then v_names := v_names || jsonb_build_object('servico', v_txt); end if;
    end if;
    if r ? 'professional_id' and r->>'professional_id' is not null then
      select name into v_txt from professionals where id = (r->>'professional_id')::uuid;
      if v_txt is not null then v_names := v_names || jsonb_build_object('profissional', v_txt); end if;
    end if;
    if r ? 'product_id' and r->>'product_id' is not null then
      select name into v_txt from products where id = (r->>'product_id')::uuid;
      if v_txt is not null then v_names := v_names || jsonb_build_object('produto', v_txt); end if;
    end if;
    if tg_table_name = 'salon_members' and r->>'user_id' is not null then
      select coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', u.email) into v_txt
        from auth.users u where u.id = (r->>'user_id')::uuid;
      if v_txt is not null then v_names := v_names || jsonb_build_object('pessoa', v_txt); end if;
    end if;
  exception when others then
    null; -- nomes são só um extra: nunca impedem o registro
  end;
  if v_names <> '{}'::jsonb then v_details := v_details || jsonb_build_object('nomes', v_names); end if;

  -- quem fez
  if v_uid is null then
    v_kind := 'sistema'; v_label := case when tg_table_name in ('appointments', 'clients', 'reviews') then 'Cliente pelo link' else 'Sistema' end;
  else
    select case when m.role = 'owner' then 'dono' else 'equipe' end,
           coalesce(p.name, u.raw_user_meta_data->>'full_name', u.email, 'Equipe')
             || case when m.role = 'owner' then ' (dono)' else '' end
      into v_kind, v_label
      from salon_members m
      left join professionals p on p.id = m.professional_id
      left join auth.users u on u.id = m.user_id
     where m.salon_id = v_salon and m.user_id = v_uid;
    if v_kind is null and exists (select 1 from platform_admins where user_id = v_uid) then
      v_kind := 'sistema'; v_label := 'Administrador da plataforma';
    end if;
    if v_kind is null then
      select 'cliente', 'Cliente ' || coalesce(c.name, c.phone) into v_kind, v_label
        from clients c where c.salon_id = v_salon and c.user_id = v_uid limit 1;
    end if;
    if v_kind is null then
      select 'cliente', coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', u.email, 'Usuário')
        into v_kind, v_label from auth.users u where u.id = v_uid;
    end if;
  end if;

  insert into audit_logs (salon_id, actor_id, actor_label, actor_kind, action, entity, entity_id, details)
  values (
    v_salon, v_uid, coalesce(v_label, 'Sistema'), coalesce(v_kind, 'sistema'),
    case tg_op when 'INSERT' then 'criou' when 'UPDATE' then 'alterou' else 'apagou' end,
    tg_table_name,
    coalesce(r->>'id', r->>'code', r->>'user_id'),
    v_details
  );
  return null;
end $$;

-- 2. Avisos ao dono ------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'novo', 'desmarcado', 'remarcado', 'teste',
  'lembrete', 'vaga', 'retorno', 'avaliacao', 'carrinho', 'nota_baixa', 'pacote'));

-- Venda de pacote feita por alguém da equipe (não o dono): o dono acompanha.
create or replace function private.package_sale_alert_trigger()
returns trigger
language plpgsql security definer set search_path = public, private as $$
declare
  v_seller text;
  v_client text;
begin
  begin
    if auth.uid() is not null and not public.is_salon_owner(new.salon_id) then
      select coalesce(p.name, u.raw_user_meta_data->>'full_name', u.email, 'Alguém da equipe') into v_seller
        from public.salon_members m
        left join public.professionals p on p.id = m.professional_id
        left join auth.users u on u.id = m.user_id
       where m.salon_id = new.salon_id and m.user_id = auth.uid();
      select coalesce(nullif(trim(name), ''), phone) into v_client from public.clients where id = new.client_id;
      insert into public.notifications (user_id, salon_id, kind, title, body, url)
      select m.user_id, new.salon_id, 'pacote',
             left(coalesce(v_seller, 'Alguém da equipe') || ' vendeu um pacote 📦', 200),
             left('"' || new.name || '" para ' || coalesce(v_client, 'cliente') || ' por R$ '
                  || to_char(new.price_cents / 100.0, 'FM999G990D00')
                  || coalesce(' · ' || nullif(trim(new.notes), ''), ''), 300),
             '/painel/clientes/' || new.client_id || '?aba=pacotes'
        from public.salon_members m
       where m.salon_id = new.salon_id and m.role = 'owner';
    end if;
  exception when others then
    raise warning 'aviso da venda de pacote % falhou: %', new.id, sqlerrm;
  end;
  return null;
end $$;
revoke execute on function private.package_sale_alert_trigger() from public, anon, authenticated;

drop trigger if exists client_packages_sale_alert on public.client_packages;
create trigger client_packages_sale_alert after insert on public.client_packages
  for each row execute function private.package_sale_alert_trigger();

-- Toda avaliação nova: o dono recebe (nota baixa continua com alerta próprio)
-- e o profissional avaliado recebe a nota dele.
create or replace function private.review_alert_trigger()
returns trigger
language plpgsql security definer set search_path = public, private as $$
declare
  v_client text;
  v_pro text;
  v_pro_user uuid;
  v_low int := least(new.salon_rating, new.professional_rating);
begin
  begin
    select coalesce(nullif(trim(new.reviewer_name), ''), nullif(trim(name), ''), phone) into v_client
      from public.clients where id = new.client_id;
    select name, user_id into v_pro, v_pro_user from public.professionals where id = new.professional_id;
    if v_low <= 3 then
      insert into public.notifications (user_id, salon_id, appointment_id, kind, title, body, url)
      select m.user_id, new.salon_id, new.appointment_id, 'nota_baixa',
             left('Nota baixa: ' || coalesce(v_client, 'cliente') || ' deu ' || v_low || '★', 200),
             left('Salão ' || new.salon_rating || '★ · ' || coalesce(v_pro, 'profissional') || ' ' || new.professional_rating || '★'
                  || coalesce(' · "' || new.comment || '"', '') || ' · Fale com o cliente antes que vire avaliação pública.', 300),
             '/painel/avaliacoes'
        from public.salon_members m
       where m.salon_id = new.salon_id and m.role = 'owner';
    else
      insert into public.notifications (user_id, salon_id, appointment_id, kind, title, body, url)
      select m.user_id, new.salon_id, new.appointment_id, 'avaliacao',
             left('Nova avaliação ' || repeat('★', new.salon_rating) || ' de ' || coalesce(v_client, 'cliente'), 200),
             left('Salão ' || new.salon_rating || '★ · ' || coalesce(v_pro, 'profissional') || ' ' || new.professional_rating || '★'
                  || coalesce(' · "' || new.comment || '"', ''), 300),
             '/painel/avaliacoes'
        from public.salon_members m
       where m.salon_id = new.salon_id and m.role = 'owner';
    end if;
    -- o profissional avaliado (se tem login e não é o dono, que já recebeu acima)
    if v_pro_user is not null and not exists (
      select 1 from public.salon_members m where m.salon_id = new.salon_id and m.user_id = v_pro_user and m.role = 'owner'
    ) then
      insert into public.notifications (user_id, salon_id, appointment_id, kind, title, body, url)
      values (v_pro_user, new.salon_id, new.appointment_id, 'avaliacao',
              left('Você recebeu ' || repeat('★', new.professional_rating) || ' de ' || coalesce(v_client, 'cliente'), 200),
              left(coalesce('"' || new.comment || '"', 'Avaliação do seu atendimento.'), 300),
              '/painel/avisos');
    end if;
  exception when others then
    raise warning 'alerta da avaliação % falhou: %', new.id, sqlerrm;
  end;
  return null;
end $$;
