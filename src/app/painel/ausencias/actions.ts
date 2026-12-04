"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSalon } from "@/lib/session";
import { zonedToDate } from "@/lib/time";

function back(pro: string, params: string): never {
  redirect(`/painel/ausencias?prof=${pro}&${params}`);
}

/** Quem pode mexer nas ausências deste profissional: o dono ou ele mesmo. */
async function allowed(pro: string) {
  const ctx = await requireSalon();
  const { membership } = ctx;
  if (membership.role !== "owner" && membership.professional_id !== pro) {
    redirect(`/painel/ausencias?erro=${encodeURIComponent("Você só pode mexer nas suas próprias ausências.")}`);
  }
  return ctx;
}

/** Registra uma ausência (dia inteiro ou algumas horas). Ninguém consegue agendar nesse período. */
export async function addAbsence(formData: FormData) {
  const pro = String(formData.get("professional_id") ?? "");
  const { supabase, membership } = await allowed(pro);
  const tz = membership.salon.timezone;
  const startDay = String(formData.get("start_day") ?? "");
  const endDay = String(formData.get("end_day") ?? "") || startDay;
  const allDay = formData.get("kind") !== "horas";
  const startTime = allDay ? "00:00" : String(formData.get("start_time") ?? "");
  const endTime = allDay ? "23:59" : String(formData.get("end_time") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDay)) back(pro, "erro=" + encodeURIComponent("Escolha o dia."));
  if (!startTime || !endTime) back(pro, "erro=" + encodeURIComponent("Escolha o horário."));
  const starts = zonedToDate(startDay, startTime, tz);
  let ends = zonedToDate(endDay, endTime, tz);
  if (allDay) ends = new Date(ends.getTime() + 60_000);
  if (ends <= starts) back(pro, "erro=" + encodeURIComponent("O fim precisa ser depois do início."));
  if (ends.getTime() < Date.now()) back(pro, "erro=" + encodeURIComponent("Esse período já passou."));

  const reason = String(formData.get("reason") ?? "").trim().slice(0, 80) || "Ausência";
  const { error } = await supabase.from("time_blocks").insert({
    professional_id: pro,
    starts_at: starts.toISOString(),
    ends_at: ends.toISOString(),
    reason,
  });
  if (error) back(pro, "erro=" + encodeURIComponent(error.message));

  // horários já marcados no período: o bloqueio não desmarca ninguém, só avisa
  const { count } = await supabase
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("professional_id", pro)
    .eq("status", "confirmed")
    .lt("starts_at", ends.toISOString())
    .gt("ends_at", starts.toISOString());
  revalidatePath("/painel/ausencias");
  revalidatePath("/painel/agenda");
  back(pro, count ? `ok=1&conflitos=${count}` : "ok=1");
}

/** Apaga a ausência (desfaz). */
export async function removeAbsence(formData: FormData) {
  const pro = String(formData.get("professional_id") ?? "");
  const { supabase } = await allowed(pro);
  const { error } = await supabase
    .from("time_blocks")
    .delete()
    .eq("id", String(formData.get("block_id") ?? ""))
    .eq("professional_id", pro);
  if (error) back(pro, "erro=" + encodeURIComponent(error.message));
  revalidatePath("/painel/ausencias");
  revalidatePath("/painel/agenda");
  back(pro, "ok=removida");
}
