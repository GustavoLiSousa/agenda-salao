import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, dayKey, formatTime, zonedToDate } from "./time";
import { loadDayOverrides, periodsOn } from "./work-hours";

export type FreePro = { id: string; name: string; slot_step_min: number; photo_url: string | null };
/** Um trecho livre de verdade (ms): do fim de um cliente até o próximo, ou até o fim do expediente. */
export type FreeGap = { start: number; end: number };
export type FreeResult = { pro: FreePro; byDay: Map<string, FreeGap[]>; dur: number };

const MIN = 60_000;

/** Faixas para o texto e a arte: "14:30–18:00". */
export function toRanges(gaps: FreeGap[], tz: string) {
  return gaps.map((g) => `${formatTime(new Date(g.start), tz)}–${formatTime(new Date(g.end), tz)}`);
}

/**
 * Inícios avulsos (modelos "grade" e "turnos" da arte): cada trecho livre a partir do começo dele,
 * de intervalo em intervalo do profissional, enquanto couber o serviço mais curto. Igual às vagas da Agenda.
 */
export function toTimes(gaps: FreeGap[], stepMin: number, durMin: number, tz: string) {
  const step = (stepMin >= 5 ? stepMin : 30) * MIN;
  const out: string[] = [];
  for (const g of gaps)
    for (let t = g.start; t + durMin * MIN <= g.end; t += step) out.push(formatTime(new Date(t), tz));
  return out;
}

/**
 * Tira os ocupados de um período e devolve os trechos livres que cabem pelo menos `minMs`.
 * Períodos encostados ou sobrepostos (dois turnos) viram um só.
 */
export function subtractBusy(periods: FreeGap[], busy: FreeGap[], minMs: number): FreeGap[] {
  const merged: FreeGap[] = [];
  for (const p of [...periods].filter((p) => p.end > p.start).sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && p.start <= last.end) last.end = Math.max(last.end, p.end);
    else merged.push({ ...p });
  }
  const sorted = [...busy].sort((a, b) => a.start - b.start);
  const out: FreeGap[] = [];
  for (const p of merged) {
    let cursor = p.start;
    for (const b of sorted) {
      if (b.end <= cursor || b.start >= p.end) continue;
      if (b.start - cursor >= minMs) out.push({ start: cursor, end: b.start });
      cursor = Math.max(cursor, b.end);
    }
    if (p.end - cursor >= minMs) out.push({ start: cursor, end: p.end });
  }
  return out;
}

/**
 * Horários livres de cada profissional entre dois dias, do jeito que a Agenda mostra:
 * expediente menos clientes marcados e bloqueios, a partir de agora e só até onde a agenda está aberta.
 * Um trecho só entra se couber o serviço mais curto que o profissional faz.
 */
export async function freeSlots(
  supabase: SupabaseClient,
  salonId: string,
  from: string,
  to: string,
  onlyPro?: string | null,
): Promise<FreeResult[]> {
  let prosQuery = supabase
    .from("professionals")
    .select("id, name, slot_step_min, photo_url")
    .eq("salon_id", salonId)
    .eq("active", true)
    .order("name");
  if (onlyPro) prosQuery = prosQuery.eq("id", onlyPro);
  const { data: pros } = await prosQuery.returns<FreePro[]>();
  const ids = (pros ?? []).map((p) => p.id);
  if (!ids.length) return [];

  const tzRow = await supabase.from("salons").select("timezone").eq("id", salonId).single<{ timezone: string }>();
  const tz = tzRow.data?.timezone ?? "America/Sao_Paulo";
  const fromIso = zonedToDate(from, "00:00", tz).toISOString();
  const toIso = zonedToDate(addDays(to, 1), "00:00", tz).toISOString();

  type Appt = {
    professional_id: string;
    starts_at: string;
    ends_at: string;
    payment_status: string | null;
    hold_expires_at: string | null;
    walk_in?: boolean;
  };
  const apptQuery = (cols: string) =>
    supabase
      .from("appointments")
      .select(cols)
      .in("professional_id", ids)
      .neq("status", "cancelled")
      .lt("starts_at", toIso)
      .gt("ends_at", fromIso)
      .returns<Appt[]>();

  const [{ data: links }, apptRes, { data: blocks }, { data: hours }, overrides] = await Promise.all([
    supabase
      .from("professional_services")
      .select("professional_id, duration_min, service:services(duration_min, active)")
      .in("professional_id", ids)
      .returns<
        { professional_id: string; duration_min: number | null; service: { duration_min: number; active: boolean } | null }[]
      >(),
    apptQuery("professional_id, starts_at, ends_at, payment_status, hold_expires_at, walk_in"),
    supabase
      .from("time_blocks")
      .select("professional_id, starts_at, ends_at")
      .in("professional_id", ids)
      .lt("starts_at", toIso)
      .gt("ends_at", fromIso)
      .returns<{ professional_id: string; starts_at: string; ends_at: string }[]>(),
    supabase
      .from("working_hours")
      .select("professional_id, weekday, start_time, end_time")
      .in("professional_id", ids)
      .returns<{ professional_id: string; weekday: number; start_time: string; end_time: string }[]>(),
    // expediente diferente em alguma data (ex.: 24/12 das 03:00 às 23:59)
    loadDayOverrides(supabase, ids, from, to),
  ]);
  // Sem a coluna do encaixe (SQL antigo), busca sem ela
  const appts = apptRes.error
    ? (await apptQuery("professional_id, starts_at, ends_at, payment_status, hold_expires_at")).data
    : apptRes.data;

  const now = Date.now();
  // Hoje: começa no próximo múltiplo de 5 minutos
  const nowStart = Math.ceil(now / (5 * MIN)) * 5 * MIN;
  const dayList: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dayList.push(d);

  return Promise.all(
    (pros ?? []).map(async (p) => {
      const durs = (links ?? [])
        .filter((l) => l.professional_id === p.id && l.service?.active)
        .map((l) => l.duration_min ?? l.service!.duration_min)
        .filter((d) => d > 0)
        .sort((a, b) => a - b);
      const byDay = new Map<string, FreeGap[]>();
      if (!durs.length) return { pro: p, byDay, dur: 30 };
      const dur = durs[0];

      // Até onde a agenda dele está aberta para marcar (liberação semanal ou dias à frente)
      const { data: openUntil } = await supabase.rpc("booking_open_until", { p_professional: p.id });
      const limit = openUntil ? Date.parse(openUntil as string) : Infinity;

      // Encaixe não ocupa vaga; sinal pendente que já venceu não segura o horário
      const busy: FreeGap[] = [
        ...(appts ?? [])
          .filter(
            (a) =>
              a.professional_id === p.id &&
              !a.walk_in &&
              !(a.payment_status === "pending" && a.hold_expires_at && Date.parse(a.hold_expires_at) < now),
          )
          .map((a) => ({ start: Date.parse(a.starts_at), end: Date.parse(a.ends_at) })),
        ...(blocks ?? [])
          .filter((b) => b.professional_id === p.id)
          .map((b) => ({ start: Date.parse(b.starts_at), end: Date.parse(b.ends_at) })),
      ];

      for (const day of dayList) {
        const periods = periodsOn(hours ?? [], overrides, p.id, day).map((w) => ({
            start: Math.max(zonedToDate(day, w.start_time.slice(0, 5), tz).getTime(), nowStart),
            end: Math.min(zonedToDate(day, w.end_time.slice(0, 5), tz).getTime(), limit),
          }));
        const gaps = subtractBusy(periods, busy, dur * MIN).filter((g) => dayKey(new Date(g.start), tz) === day);
        if (gaps.length) byDay.set(day, gaps);
      }
      return { pro: p, byDay, dur };
    }),
  );
}
