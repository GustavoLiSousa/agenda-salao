"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { claimTokens, rememberBookingToken } from "@/lib/client-area";
import { captchaOk } from "@/lib/captcha";
import { deliverAll } from "@/lib/automations";

export type BookState = { error?: string };

function cleanError(message: string) {
  // mensagens do banco já vêm em português; esconde detalhes técnicos
  return message.replace(/^.*?ERROR:\s*/, "");
}

export async function bookAction(_: BookState, formData: FormData): Promise<BookState> {
  const slug = String(formData.get("slug"));
  const startsAt = String(formData.get("starts_at") ?? "");
  const rescheduleToken = String(formData.get("remarcar") ?? "");
  if (!startsAt) return { error: "Escolha um horário." };

  const supabase = await createClient();

  if (rescheduleToken) {
    const { data, error } = await supabase.rpc("reschedule_by_token", {
      p_token: rescheduleToken,
      p_new_start: startsAt,
    });
    if (error) return { error: cleanError(error.message) };
    after(deliverAll); // avisa o profissional no celular
    await rememberBookingToken(String(data));
    redirect(`/${slug}/agendamento/${data}?remarcado=1`);
  }

  if (!(await captchaOk(formData))) {
    return { error: "Não conseguimos confirmar que você não é um robô. Tente de novo." };
  }

  const { data, error } = await supabase.rpc("book_as_guest", {
    p_professional: String(formData.get("professional_id")),
    p_service: String(formData.get("service_id")),
    p_starts_at: startsAt,
    p_name: String(formData.get("name") ?? ""),
    p_phone: String(formData.get("phone") ?? ""),
  });
  if (error) return { error: cleanError(error.message) };
  after(deliverAll); // avisa o profissional no celular
  await rememberBookingToken(String(data));
  // cliente com a conta aberta: o horário já aparece em "Meus agendamentos"
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) await claimTokens(supabase, [String(data)]);
  redirect(`/${slug}/agendamento/${data}?novo=1`);
}

export type WaitlistState = { error?: string; token?: string; day?: string };

/** Entra na lista de espera de um dia cheio. */
export async function joinWaitlistAction(_: WaitlistState, formData: FormData): Promise<WaitlistState> {
  const day = String(formData.get("day") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "Escolha o dia." };
  const supabase = await createClient();
  const professional = String(formData.get("professional_id") ?? "");
  const { data, error } = await supabase.rpc("join_waitlist", {
    p_salon: String(formData.get("salon_id")),
    p_service: String(formData.get("service_id")),
    p_professional: formData.get("any_professional") === "on" || !professional ? null : professional,
    p_day: day,
    p_name: String(formData.get("name") ?? ""),
    p_phone: String(formData.get("phone") ?? ""),
  });
  if (error) {
    if (error.code === "PGRST202") return { error: "A lista de espera ainda não está ativa neste salão." };
    return { error: cleanError(error.message) };
  }
  return { token: String(data), day };
}

export async function leaveWaitlistAction(token: string) {
  const supabase = await createClient();
  await supabase.rpc("leave_waitlist", { p_token: token });
}

/**
 * Guarda o agendamento que está sendo feito, para mandar uma mensagem de ajuda
 * se a pessoa sair sem concluir. Silencioso: nunca mostra erro.
 */
export async function saveDraftAction(input: {
  salonId: string;
  serviceId: string;
  professionalId: string | null;
  startsAt: string | null;
  name: string;
  phone: string;
}) {
  try {
    const supabase = await createClient();
    await supabase.rpc("save_booking_draft", {
      p_salon: input.salonId,
      p_service: input.serviceId,
      p_professional: input.professionalId,
      p_starts_at: input.startsAt,
      p_name: input.name.slice(0, 80),
      p_phone: input.phone.slice(0, 30),
    });
  } catch {}
}
