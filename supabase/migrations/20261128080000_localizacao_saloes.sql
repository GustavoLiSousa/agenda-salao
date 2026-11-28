-- =====================================================================
-- Salões perto do cliente
--
-- Cada salão pode ter um ponto no mapa (latitude/longitude). O dono
-- marca em Ajustes (pelo GPS estando no salão, ou achando pelo endereço).
-- A função nearby_salons devolve os salões mais perto de um ponto,
-- com a distância em metros (em linha reta). Salão sem ponto no mapa
-- não entra na lista de perto, mas continua aparecendo na busca.
-- Só cria coisas novas: pode rodar mais de uma vez sem problema.
-- =====================================================================

alter table public.salons add column if not exists latitude double precision;
alter table public.salons add column if not exists longitude double precision;

alter table public.salons drop constraint if exists salons_location_valid;
-- os dois juntos (ou nenhum), e dentro do mapa
alter table public.salons add constraint salons_location_valid check (
  (latitude is null) = (longitude is null)
  and (latitude is null or (latitude between -90 and 90 and longitude between -180 and 180))
);

create or replace function public.nearby_salons(
  p_lat double precision,
  p_lng double precision,
  p_limit int default 15
)
returns table (
  id uuid, slug text, name text, logo_url text, address text, whatsapp text,
  distance_m int
)
language sql stable security invoker set search_path = public as $$
  select x.id, x.slug, x.name, x.logo_url, x.address, x.whatsapp, round(x.d)::int
    from (
      select s.*,
             -- distância em linha reta (fórmula de haversine, raio da Terra 6.371 km)
             2 * 6371000 * asin(least(1, sqrt(
               power(sin(radians(s.latitude - p_lat) / 2), 2)
               + cos(radians(p_lat)) * cos(radians(s.latitude))
                 * power(sin(radians(s.longitude - p_lng) / 2), 2)
             ))) as d
        from public.salons s
       where s.latitude is not null and s.longitude is not null
    ) x
   where p_lat between -90 and 90 and p_lng between -180 and 180
   order by x.d
   limit least(greatest(coalesce(p_limit, 15), 1), 50);
$$;

grant execute on function public.nearby_salons(double precision, double precision, int) to anon, authenticated;
