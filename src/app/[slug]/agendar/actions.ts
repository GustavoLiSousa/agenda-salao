"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { claimTokens, rememberBookingToken } from "@/lib/client-area";
import { captchaOk } from "@/lib/captcha";
import { deliverPushes } from "@/lib/push";
import { accountPhone, cleanPhone, isValidPhone } from "@/lib/phone";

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
    after(deliverPushes); // avisa o profissional no celular
    await rememberBookingToken(String(data));
    redirect(`/${slug}/agendamento/${data}?remarcado=1`);
  }

  // novo agendamento só com a conta aberta
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(`/entrar?aba=cliente&next=${encodeURIComponent(`/${slug}/agendar`)}`);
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
  after(deliverPushes); // avisa o profissional no celular
  await rememberBookingToken(String(data));
  // o horário já aparece em "Meus agendamentos"
  await claimTokens(supabase, [String(data)]);
  if (user) {
    // conta ainda sem WhatsApp: fica com o número usado neste agendamento
    const phone = cleanPhone(formData.get("phone"));
    if (!accountPhone(user.user_metadata) && isValidPhone(phone)) {
      await supabase.auth.updateUser({ data: { phone } });
    }
  }
  redirect(`/${slug}/agendamento/${data}?novo=1`);
}

/** Vários serviços no mesmo dia (combo): marca tudo junto ou nada. */
export async function bookComboAction(_: BookState, formData: FormData): Promise<BookState> {
  const slug = String(formData.get("slug"));
  let items: { professional_id: string; service_id: string; starts_at: string }[] = [];
  try {
    items = JSON.parse(String(formData.get("items") ?? "[]"));
  } catch {}
  if (!Array.isArray(items) || items.length < 2) return { error: "Escolha uma das opções de horário." };

  if (!(await captchaOk(formData))) {
    return { error: "Não conseguimos confirmar que você não é um robô. Tente de novo." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("book_combo_as_guest", {
    p_items: items.slice(0, 4).map((i) => ({
      professional_id: String(i.professional_id),
      service_id: String(i.service_id),
      starts_at: String(i.starts_at),
    })),
    p_name: String(formData.get("name") ?? ""),
    p_phone: String(formData.get("phone") ?? ""),
  });
  if (error) return { error: cleanError(error.message) };
  const tokens = ((data ?? []) as string[]).map(String);
  if (!tokens.length) return { error: "Não foi possível marcar. Tente de novo." };
  await rememberBookingToken(tokens);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    await claimTokens(supabase, tokens);
    // conta ainda sem WhatsApp: fica com o número usado neste agendamento
    const phone = cleanPhone(formData.get("phone"));
    if (!accountPhone(user.user_metadata) && isValidPhone(phone)) {
      await supabase.auth.updateUser({ data: { phone } });
    }
  }
  redirect(`/${slug}/agendamento/${tokens[0]}?novo=1`);
}
