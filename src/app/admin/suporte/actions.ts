"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/session";
import { ADMIN_CHOICES, supportError } from "@/lib/support";

export type AdminSupportState = { error?: string; ok?: number };

const ticketId = (fd: FormData) => {
  const n = Number(fd.get("id"));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

/** O suporte responde no chamado. */
export async function adminReply(_: AdminSupportState, fd: FormData): Promise<AdminSupportState> {
  const { supabase } = await requireAdmin();
  const id = ticketId(fd);
  const body = String(fd.get("body") ?? "").trim();
  if (!id) return { error: "Chamado não encontrado." };
  if (!body) return { error: "Escreva a mensagem." };
  const { error } = await supabase.rpc("support_reply", { p_ticket: id, p_body: body.slice(0, 4000) });
  if (error) return { error: supportError(error.message) };
  revalidatePath("/admin", "layout");
  return { ok: Date.now() };
}

/** Muda a situação (ex.: "Corrigido" pede a confirmação de quem abriu). */
export async function adminSetStatus(_: AdminSupportState, fd: FormData): Promise<AdminSupportState> {
  const { supabase } = await requireAdmin();
  const id = ticketId(fd);
  const status = String(fd.get("status") ?? "");
  if (!id) return { error: "Chamado não encontrado." };
  const valid = [...ADMIN_CHOICES.problema, ...ADMIN_CHOICES.ideia].some((c) => c.value === status);
  if (!valid) return { error: "Escolha uma situação." };
  const { error } = await supabase.rpc("support_set_status", { p_ticket: id, p_status: status });
  if (error) return { error: supportError(error.message) };
  revalidatePath("/admin", "layout");
  return { ok: Date.now() };
}
