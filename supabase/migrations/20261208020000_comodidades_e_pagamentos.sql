-- Comodidades e formas de pagamento do salão (só informação para o cliente).
-- Rodar no SQL Editor do Supabase ANTES do merge do PR. Pode rodar mais de uma vez.

alter table public.salons
  add column if not exists amenities text[] not null default '{}',
  add column if not exists parking text,
  add column if not exists parking_note text,
  add column if not exists payment_methods text[] not null default '{}',
  add column if not exists amenities_note text;

alter table public.salons drop constraint if exists salons_parking_check;
alter table public.salons
  add constraint salons_parking_check check (parking is null or parking in ('nao', 'gratis', 'pago'));

alter table public.salons drop constraint if exists salons_parking_note_len;
alter table public.salons
  add constraint salons_parking_note_len check (parking_note is null or length(parking_note) <= 60);

alter table public.salons drop constraint if exists salons_amenities_note_len;
alter table public.salons
  add constraint salons_amenities_note_len check (amenities_note is null or length(amenities_note) <= 200);

-- conferir:
select count(*) as saloes, count(*) filter (where cardinality(payment_methods) > 0) as com_pagamento from public.salons;
