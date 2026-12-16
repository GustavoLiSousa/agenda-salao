import type { SupabaseClient } from "@supabase/supabase-js";
import { weekdayOf } from "@/lib/time";

/** Horário fixo da semana (tabela working_hours). */
export type WeeklyHour = { professional_id: string; weekday: number; start_time: string; end_time: string };
/** Expediente diferente numa data só (tabela working_day_overrides). */
export type DayOverride = { professional_id: string; day: string; start_time: string; end_time: string };
export type Period = { start_time: string; end_time: string };

/**
 * Exceções de expediente dos profissionais entre duas datas (AAAA-MM-DD, inclusive).
 * Se o banco ainda não tem a tabela (SQL não rodou), devolve vazio e tudo segue pelo horário da semana.
 */
export async function loadDayOverrides(supabase: SupabaseClient, proIds: string[], from: string, to: string) {
  if (!proIds.length) return [] as DayOverride[];
  const { data, error } = await supabase
    .from("working_day_overrides")
    .select("professional_id, day, start_time, end_time")
    .in("professional_id", proIds)
    .gte("day", from)
    .lte("day", to)
    .order("start_time")
    .returns<DayOverride[]>();
  return error ? [] : (data ?? []);
}

/** O profissional tem expediente diferente nesta data? */
export function hasOverride(overrides: DayOverride[], proId: string, day: string) {
  return overrides.some((o) => o.professional_id === proId && o.day === day);
}

/**
 * Períodos de trabalho de um profissional numa data: a exceção do dia, se houver;
 * senão, o horário fixo daquele dia da semana. (Mesma regra de public.work_periods no banco.)
 */
export function periodsOn(weekly: WeeklyHour[], overrides: DayOverride[], proId: string, day: string): Period[] {
  const special = overrides.filter((o) => o.professional_id === proId && o.day === day);
  const list = special.length
    ? special
    : weekly.filter((w) => w.professional_id === proId && w.weekday === weekdayOf(day));
  return list
    .map((w) => ({ start_time: w.start_time, end_time: w.end_time }))
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
}
