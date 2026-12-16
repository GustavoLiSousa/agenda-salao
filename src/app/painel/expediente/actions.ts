"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSalon } from "@/lib/session";
import { addDays, isValidDay, todayIn, zonedToDate } from "@/lib/time";

function back(pro: string, params: string): never {
  redirect(`/painel/expediente?prof=${pro}&${params}`);
}
const err = (pro: string, msg: string, day?: string) =>
  back(pro, `${day ? `data=${day}&` : ""}erro=${encodeURIComponent(msg)}`);

/** Quem pode mexer no expediente deste profissional: o dono ou ele mesmo. */
async function allowed(pro: string) {
  const ctx = await requireSalon();
  const { membership } = ctx;
  if (membership.role !== "owner" && membership.professional_id !== pro) {
    redirect(`/painel/expediente?erro=${encodeURIComponent("Você só pode mudar o seu próprio expediente.")}`);
  }
  return ctx;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Expediente diferente numa data só (ex.: 24/12 das 03:00 às 23:59).
 * Substitui o horário da semana apenas nesse dia; as outras semanas continuam iguais.
 */
export async function saveDayHours(formData: FormData) {
  const pro = String(formData.get("professional_id") ?? "");
  const { supabase, membership } = await allowed(pro);
  const tz = membership.salon.timezone;
  const day = String(formData.get("day") ?? "");
  if (!isValidDay(day)) err(pro, "Escolha o dia.");
  if (day < todayIn(tz)) err(pro, "Esse dia já passou.", day);

  const rows: { professional_id: string; day: string; start_time: string; end_time: string }[] = [];
  for (const part of [1, 2]) {
    const start = String(formData.get(`start${part}`) ?? "");
    const end = String(formData.get(`end${part}`) ?? "");
    if (!start && !end) continue;
    if (!TIME.test(start) || !TIME.test(end)) err(pro, "Preencha a entrada e a saída.", day);
    if (end <= start) err(pro, "A saída precisa ser depois da entrada.", day);
    rows.push({ professional_id: pro, day, start_time: start, end_time: end });
  }
  if (!rows.length) err(pro, "Preencha a entrada e a saída.", day);
  rows.sort((a, b) => a.start_time.localeCompare(b.start_time));
  if (rows.length === 2 && rows[1].start_time < rows[0].end_time)
    err(pro, "Os dois períodos não podem se sobrepor.", day);

  // troca o que havia para esse dia pelo novo expediente
  const { error: delErr } = await supabase
    .from("working_day_overrides")
    .delete()
    .eq("professional_id", pro)
    .eq("day", day);
  if (delErr) err(pro, delErr.message, day);
  const { error } = await supabase.from("working_day_overrides").insert(rows);
  if (error) err(pro, error.message, day);

  // horários já marcados que ficaram fora do novo expediente: não desmarca ninguém, só avisa
  const { data: appts } = await supabase
    .from("appointments")
    .select("starts_at, ends_at")
    .eq("professional_id", pro)
    .eq("status", "confirmed")
    .gte("starts_at", zonedToDate(day, "00:00", tz).toISOString())
    .lt("starts_at", zonedToDate(addDays(day, 1), "00:00", tz).toISOString())
    .returns<{ starts_at: string; ends_at: string }[]>();
  const outside = (appts ?? []).filter((a) => {
    const s = Date.parse(a.starts_at);
    const e = Date.parse(a.ends_at);
    return !rows.some(
      (r) => zonedToDate(day, r.start_time, tz).getTime() <= s && e <= zonedToDate(day, r.end_time, tz).getTime(),
    );
  }).length;

  revalidatePath("/painel/expediente");
  revalidatePath("/painel/agenda");
  back(pro, outside ? `ok=1&data=${day}&fora=${outside}` : `ok=1&data=${day}`);
}

/** Volta o dia ao horário normal da semana. */
export async function clearDayHours(formData: FormData) {
  const pro = String(formData.get("professional_id") ?? "");
  const { supabase } = await allowed(pro);
  const day = String(formData.get("day") ?? "");
  if (!isValidDay(day)) err(pro, "Dia inválido.");
  const { error } = await supabase
    .from("working_day_overrides")
    .delete()
    .eq("professional_id", pro)
    .eq("day", day);
  if (error) err(pro, error.message);
  revalidatePath("/painel/expediente");
  revalidatePath("/painel/agenda");
  back(pro, "ok=normal");
}
