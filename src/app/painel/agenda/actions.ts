"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { deliverAll } from "@/lib/automations";
import { requireSalon } from "@/lib/session";
import { zonedToDate } from "@/lib/time";

function back(returnTo: string, params: string): never {
  const sep = returnTo.includes("?") ? "&" : "?";
  redirect(`${returnTo}${sep}${params}`);
}

function safeReturn(v: FormDataEntryValue | null) {
  const s = String(v ?? "");
  return s.startsWith("/painel/agenda") ? s : "/painel/agenda";
}

export async function setStatus(formData: FormData) {
  const { supabase } = await requireSalon();
  const id = String(formData.get("id"));
  const status = String(formData.get("status"));
  const returnTo = safeReturn(formData.get("return_to"));

  if (status === "cancelled") {
    const { error } = await supabase.rpc("cancel_appointment", {
      p_appointment: id,
      p_reason: "Desmarcado pelo salão",
    });
    if (error) back(returnTo, `erro=${encodeURIComponent(error.message)}`);
    after(deliverAll);
  } else if (["completed", "no_show", "confirmed"].includes(status)) {
    const { error } = await supabase.from("appointments").update({ status }).eq("id", id);
    if (error) back(returnTo, `erro=${encodeURIComponent(error.message)}`);
  }
  revalidatePath("/painel/agenda");
  redirect(returnTo);
}

export type StaffBookState = { error?: string };

export async function bookByStaff(_: StaffBookState, formData: FormData): Promise<StaffBookState> {
  const { supabase, membership } = await requireSalon();
  const day = String(formData.get("day") ?? "");
  const time = String(formData.get("time") ?? "");
  if (!day || !time) return { error: "Escolha o dia e o horário." };
  if (!String(formData.get("phone") ?? "").trim())
    return { error: "Escolha um cliente da lista ou cadastre um novo." };
  const startsAt = zonedToDate(day, time, membership.salon.timezone).toISOString();

  const { error } = await supabase.rpc("book_by_staff", {
    p_professional: String(formData.get("professional_id")),
    p_service: String(formData.get("service_id")),
    p_starts_at: startsAt,
    p_name: String(formData.get("name") ?? ""),
    p_phone: String(formData.get("phone") ?? ""),
    p_notes: String(formData.get("notes") ?? ""),
  });
  if (error) return { error: error.message };
  after(deliverAll);

  revalidatePath("/painel/agenda");
  redirect(`/painel/agenda?data=${String(formData.get("day"))}&ok=1`);
}

const REMOVED_SLOT_REASON = "Horário removido da agenda";

/** Tira um horário livre do dia (imprevisto). Vira um bloqueio que pode ser desfeito. */
export async function removeFreeSlot(formData: FormData) {
  const { supabase, membership } = await requireSalon();
  const returnTo = safeReturn(formData.get("return_to"));
  const pro = String(formData.get("professional_id") ?? "");
  const day = String(formData.get("day") ?? "");
  const start = String(formData.get("start") ?? "");
  const end = String(formData.get("end") ?? "");
  if (membership.role !== "owner" && membership.professional_id !== pro)
    back(returnTo, "erro=" + encodeURIComponent("Você só pode mexer na sua própria agenda."));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end) || end <= start)
    back(returnTo, "erro=" + encodeURIComponent("Horário inválido."));
  const tz = membership.salon.timezone;
  const { error } = await supabase.from("time_blocks").insert({
    professional_id: pro,
    starts_at: zonedToDate(day, start, tz).toISOString(),
    ends_at: zonedToDate(day, end, tz).toISOString(),
    reason: REMOVED_SLOT_REASON,
  });
  if (error) back(returnTo, "erro=" + encodeURIComponent(error.message));
  revalidatePath("/painel/agenda");
  back(returnTo, "ok=removido");
}

/** Desfaz um bloqueio/horário removido (o horário volta a ficar livre). */
export async function restoreBlock(formData: FormData) {
  const { supabase } = await requireSalon();
  const returnTo = safeReturn(formData.get("return_to"));
  const { error } = await supabase.from("time_blocks").delete().eq("id", String(formData.get("block_id") ?? ""));
  if (error) back(returnTo, "erro=" + encodeURIComponent(error.message));
  revalidatePath("/painel/agenda");
  back(returnTo, "ok=liberado");
}
