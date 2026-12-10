-- Imagens dos serviços do salão de demonstração (arquivos em public/demo/servicos).
-- A renovação diária reaplica as imagens, então elas voltam mesmo depois de
-- recriar o salão com private.demo_create(). Pode rodar mais de uma vez.

create or replace function private.demo_set_images()
returns void language plpgsql security definer set search_path = public, private as $$
begin
  update public.services s set image_url = '/demo/servicos/' || m.file || '.jpg'
    from (values
      ('Corte feminino', 'corte-feminino'), ('Escova', 'escova'), ('Hidratação', 'hidratacao'),
      ('Coloração (raiz)', 'coloracao-raiz'), ('Mechas / luzes', 'mechas-luzes'), ('Progressiva', 'progressiva'),
      ('Corte masculino', 'corte-masculino'), ('Barba completa', 'barba-completa'), ('Corte + barba', 'corte-barba'),
      ('Manicure', 'manicure'), ('Pedicure', 'pedicure'), ('Mão e pé', 'mao-e-pe'),
      ('Alongamento em gel', 'alongamento-gel'), ('Design de sobrancelha', 'design-sobrancelha'),
      ('Design com henna', 'design-henna'), ('Limpeza de pele', 'limpeza-pele'), ('Depilação de buço', 'depilacao-buco')
    ) m(name, file)
   where s.name = m.name and s.image_url is null
     and s.salon_id in (select id from public.salons where is_demo);
end $$;

create or replace function private.demo_refresh()
returns void language plpgsql security definer set search_path = public, private as $$
declare
  s record;
  v_today date;
  d int;
begin
  perform set_config('agenda.demo_seed', 'on', true);
  perform private.demo_set_images();
  for s in select id, timezone from public.salons where is_demo loop
    v_today := (now() at time zone s.timezone)::date;
    perform private.demo_close_past(s.id, true);
    -- algumas desmarcações no futuro
    update public.appointments set status = 'cancelled', cancelled_at = now(),
           cancel_reason = (array['Imprevisto no trabalho', 'Cliente remarcou para outra semana', 'Viagem'])[1 + floor(random() * 3)::int]
     where salon_id = s.id and status = 'confirmed' and starts_at > now() + interval '1 day' and random() < 0.012;
    for d in 0..21 loop
      perform private.demo_fill_day(s.id, v_today + d, case when d <= 2 then 0.12 else 0.06 end);
    end loop;
    perform private.demo_reviews(s.id, now() - interval '2 days', 0.3);
    -- histórico com mais de 1 ano é apagado para o banco não crescer à toa
    delete from public.appointments where salon_id = s.id and starts_at < now() - interval '400 days';
  end loop;
end $$;

revoke all on function private.demo_set_images() from public, anon, authenticated;

select private.demo_set_images();
