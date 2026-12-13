"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { deliverAdminAlerts } from "@/lib/admin-alert";
import { supportError } from "@/lib/support";
import { requireSupportUser, supportAccess } from "./session";

export type SupportState = { error?: string; ok?: number };

const text = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const ticketId = (fd: FormData) => {
  const n = Number(fd.get("id"));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

/** Abre um chamado (problema) ou manda uma ideia. */
export async function openTicket(_: SupportState, fd: FormData): Promise<SupportState> {
  const { supabase, membership } = await requireSupportUser();
  const kind = fd.get("kind") === "ideia" ? "ideia" : "problema";
  if (kind === "problema" && !(await supportAccess(membership?.salon.id)).tickets)
    return { error: "Suporte por chamado não está no plano do seu salão. Fale com quem vendeu o sistema para liberar." };
  const title = text(fd, "title");
  const body = text(fd, "body");
  if (title.length < 3) return { error: "Escreva um título com pelo menos 3 letras." };
  if (body.length < 5) return { error: "Conte um pouco mais (pelo menos 5 letras)." };
  const page = text(fd, "page");
  const { data, error } = await supabase.rpc("support_open", {
    p_kind: kind,
    p_title: title.slice(0, 120),
    p_body: body.slice(0, 4000),
    p_salon: membership?.salon.id ?? null,
    p_page: page.startsWith("/") ? page.slice(0, 300) : null,
  });
  if (error || !data) return { error: supportError(error?.message ?? "Não consegui enviar. Tente de novo.") };
  revalidatePath("/suporte");
  after(deliverAdminAlerts);
  redirect(`/suporte/${data}?enviado=1`);
}

/** Quem abriu responde no chamado. */
export async function replyTicket(_: SupportState, fd: FormData): Promise<SupportState> {
  const { supabase } = await requireSupportUser();
  const id = ticketId(fd);
  const body = text(fd, "body");
  if (!id) return { error: "Chamado não encontrado." };
  if (!body) return { error: "Escreva a mensagem." };
  const { error } = await supabase.rpc("support_reply", { p_ticket: id, p_body: body.slice(0, 4000) });
  if (error) return { error: supportError(error.message) };
  revalidatePath(`/suporte/${id}`);
  return { ok: Date.now() };
}

/** Retorno de quem abriu: resolveu ou não. */
export async function sendFeedback(_: SupportState, fd: FormData): Promise<SupportState> {
  const { supabase } = await requireSupportUser();
  const id = ticketId(fd);
  if (!id) return { error: "Chamado não encontrado." };
  const solved = fd.get("solved") === "1";
  const rating = Number(fd.get("rating"));
  const comment = text(fd, "comment");
  if (!solved && !comment) return { error: "Conte o que ainda não está funcionando." };
  const { error } = await supabase.rpc("support_feedback", {
    p_ticket: id,
    p_solved: solved,
    p_rating: solved && rating >= 1 && rating <= 5 ? Math.round(rating) : null,
    p_comment: comment ? comment.slice(0, 4000) : null,
  });
  if (error) return { error: supportError(error.message) };
  revalidatePath(`/suporte/${id}`);
  return { ok: Date.now() };
}
