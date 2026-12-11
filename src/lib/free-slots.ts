import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, dayKey, formatTime, weekdayOf, zonedToDate } from "./time";

export type FreePro = { id: string; name: string; slot_step_min: number; photo_url: string | null };
export type FreeResult = { pro: FreePro; byDay: Map<string, string[]> };

/**
 * Até quando o profissional fica livre a partir de um início (ms): o próximo horário marcado ou bloqueio,
 * ou o fim do expediente. Sem dados, usa só o tempo do serviço.
 */
export type FreeUntil = (startMs: number) => number;

/**
 * Junta horários seguidos em faixas: 09:00–11:30.
 * O fim da faixa é o fim real do tempo livre (até o próximo cliente ou o fim do expediente),
 * e nunca menos que o serviço mais curto. Inícios seguidos com um cliente no meio viram faixas separadas.
 */
export function toRanges(starts: string[], stepMin: number, durMin: number, tz: string, freeUntil?: FreeUntil) {
  const out: string[] = [];
  let first: number | null = null;
  let last: number | null = null;
  const endOf = (s: number) => Math.max(s + durMin * 60_000, freeUntil ? freeUntil(s) : 0);
  const flush = () => {
    if (first === null || last === null) return;
    out.push(`${formatTime(new Date(first), tz)}–${formatTime(new Date(endOf(last)), tz)}`);
  };
  for (const s of starts.map((x) => Date.parse(x))) {
    if (last !== null && s - last <= stepMin * 60_000 && endOf(last) >= s) {
      last = s;
      continue;
    }
    flush();
    first = s;
    last = s;
  }
  flush();
  return out;
}

/**
 * Horários livres de cada profissional entre dois dias, usando o serviço mais curto que ele faz.
 * byDay guarda os inícios (ISO) de cada dia.
 */
export async function freeSlots(
  supabase: SupabaseClient,
  salonId: string,
  from: string,
  to: string,
  onlyPro?: string | null,
): Promise<(FreeResult & { dur: number; until?: FreeUntil })[]> {
  let prosQuery = supabase
    .from("professionals")
    .select("id, name, slot_step_min, photo_url")
    .eq("salon_id", salonId)
    .eq("active", true)
    .order("name");
  if (onlyPro) prosQuery = prosQuery.eq("id", onlyPro);
  const { data: pros } = await prosQuery.returns<FreePro[]>();

  const { data: links } = await supabase
    .from("professional_services")
    .select("professional_id, service_id, duration_min, service:services(duration_min, active)")
    .in(
      "professional_id",
      (pros ?? []).map((p) => p.id),
    )
    .returns<
      {
        professional_id: string;
        service_id: string;
        duration_min: number | null;
        service: { duration_min: number; active: boolean } | null;
      }[]
    >();

  const tzRow = await supabase.from("salons").select("timezone").eq("id", salonId).single<{ timezone: string }>();
  const tz = tzRow.data?.timezone ?? "America/Sao_Paulo";

  return Promise.all(
    (pros ?? []).map(async (p) => {
      const opts = (links ?? [])
        .filter((l) => l.professional_id === p.id && l.service?.active)
        .map((l) => ({ id: l.service_id, dur: l.duration_min ?? l.service!.duration_min }))
        .sort((a, b) => a.dur - b.dur);
      const byDay = new Map<string, string[]>();
      if (!opts.length) return { pro: p, byDay, dur: 30 };
      const { data } = await supabase.rpc("available_slots", {
        p_professional: p.id,
        p_service: opts[0].id,
        p_from: from,
        p_to: to,
      });
      for (const r of (data ?? []) as { starts_at: string }[]) {
        const k = dayKey(r.starts_at, tz);
        byDay.set(k, [...(byDay.get(k) ?? []), r.starts_at]);
      }
      if (!byDay.size) return { pro: p, byDay, dur: opts[0].dur };
      return { pro: p, byDay, dur: opts[0].dur, until: await freeUntilFor(supabase, p.id, from, to, tz) };
    }),
  );
}

/** Monta o "livre até" de um profissional: horários marcados, bloqueios e expediente entre dois dias. */
async function freeUntilFor(
  supabase: SupabaseClient,
  proId: string,
  from: string,
  to: string,
  tz: string,
): Promise<FreeUntil> {
  const fromIso = zonedToDate(from, "00:00", tz).toISOString();
  const toIso = zonedToDate(addDays(to, 1), "00:00", tz).toISOString();
  const [{ data: appts }, { data: blocks }, { data: hours }] = await Promise.all([
    supabase
      .from("appointments")
      .select("starts_at, ends_at, payment_status, hold_expires_at")
      .eq("professional_id", proId)
      .eq("status", "confirmed")
      .lt("starts_at", toIso)
      .gt("ends_at", fromIso)
      .returns<{ starts_at: string; ends_at: string; payment_status: string | null; hold_expires_at: string | null }[]>(),
    supabase
      .from("time_blocks")
      .select("starts_at, ends_at")
      .eq("professional_id", proId)
      .lt("starts_at", toIso)
      .gt("ends_at", fromIso)
      .returns<{ starts_at: string; ends_at: string }[]>(),
    supabase
      .from("working_hours")
      .select("weekday, start_time, end_time")
      .eq("professional_id", proId)
      .returns<{ weekday: number; start_time: string; end_time: string }[]>(),
  ]);
  const now = Date.now();
  // Sinal pendente que já venceu não segura o horário (igual ao agendamento online)
  const busyStarts = [
    ...(appts ?? [])
      .filter((a) => !(a.payment_status === "pending" && a.hold_expires_at && Date.parse(a.hold_expires_at) < now))
      .map((a) => Date.parse(a.starts_at)),
    ...(blocks ?? []).map((b) => Date.parse(b.starts_at)),
  ].sort((a, b) => a - b);

  return (s: number) => {
    const day = dayKey(new Date(s), tz);
    const wd = weekdayOf(day);
    // fim do expediente que contém esse início (o mais longo, se houver dois turnos sobrepostos)
    let end = 0;
    for (const w of hours ?? []) {
      if (w.weekday !== wd) continue;
      const a = zonedToDate(day, w.start_time.slice(0, 5), tz).getTime();
      const b = zonedToDate(day, w.end_time.slice(0, 5), tz).getTime();
      if (a <= s && s < b) end = Math.max(end, b);
    }
    if (!end) return 0;
    const next = busyStarts.find((x) => x > s);
    return next !== undefined ? Math.min(end, next) : end;
  };
}
