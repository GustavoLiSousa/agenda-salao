// Localização: distância entre pontos, formato "350 m" / "2,4 km" e o
// cookie onde guardamos a posição aproximada do cliente.

export type Point = { lat: number; lng: number };

/** Nome do cookie com a posição do cliente (só lat,lng arredondados). */
export const CLIENT_LOCATION_COOKIE = "cliente_local";

export function isValidPoint(p: Partial<Point> | null | undefined): p is Point {
  return (
    !!p &&
    typeof p.lat === "number" &&
    typeof p.lng === "number" &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180 &&
    // 0,0 é o "não sei" de alguns aparelhos, nunca um salão de verdade
    !(p.lat === 0 && p.lng === 0)
  );
}

/** "-23.55,-46.63" -> ponto (ou null se estiver estragado). */
export function parsePoint(raw: string | null | undefined): Point | null {
  const m = /^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec((raw ?? "").trim());
  if (!m) return null;
  const p = { lat: Number(m[1]), lng: Number(m[2]) };
  return isValidPoint(p) ? p : null;
}

/** Ponto em texto, com 4 casas (~10 m): o suficiente para a distância. */
export function pointToString(p: Point) {
  return `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
}

/** Distância em linha reta, em metros (haversine). */
export function distanceMeters(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 42 -> "50 m", 870 -> "870 m", 2430 -> "2,4 km", 15600 -> "16 km". */
export function formatDistance(meters: number) {
  if (!Number.isFinite(meters) || meters < 0) return "";
  if (meters < 50) return "50 m";
  if (meters < 995) return `${Math.round(meters / 10) * 10} m`;
  const km = meters / 1000;
  if (km < 9.95) return `${km.toFixed(1).replace(".", ",")} km`;
  return `${Math.round(km).toLocaleString("pt-BR")} km`;
}
