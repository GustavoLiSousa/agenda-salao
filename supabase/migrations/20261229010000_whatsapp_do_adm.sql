-- WhatsApp do administrador da plataforma, usado no botão da faixa de licença do proprietário.
-- Só cria coisas novas e pode rodar mais de uma vez. Não bloqueia nem muda nenhum salão.

create table if not exists public.platform_settings (
  id         boolean primary key default true check (id),  -- uma linha só
  whatsapp   text check (whatsapp is null or whatsapp ~ '^55[1-9][0-9]{9,10}$'),
  updated_at timestamptz not null default now()
);
insert into public.platform_settings (id) values (true) on conflict (id) do nothing;

alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from anon, authenticated;
grant select, update on public.platform_settings to authenticated;

-- Quem lê: o administrador e quem é dono de algum salão (clientes e equipe não).
drop policy if exists "adm e donos veem o contato" on public.platform_settings;
create policy "adm e donos veem o contato" on public.platform_settings for select to authenticated
  using (
    public.is_platform_admin()
    or exists (select 1 from public.salon_members m where m.user_id = auth.uid() and m.role = 'owner')
  );
drop policy if exists "adm altera o contato" on public.platform_settings;
create policy "adm altera o contato" on public.platform_settings for update to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
