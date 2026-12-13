"use server";

import { salonFeatures } from "@/lib/plan-public";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { bookingContact, claimTokens, rememberBookingToken } from "@/lib/client-area";
import { captchaOk } from "@/lib/captcha";
import { accountPhone, cleanPhone, isValidPhone } from "@/lib/phone";
import { deliverAll } from "@/lib/automations";
import { rememberGuest, serverSecret } from "@/lib/guest";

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

  // novo agendamento com a conta aberta (ou sem login, se o salão permitir)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!(await captchaOk(formData))) {
    return { error: "Não conseguimos confirmar que você não é um robô. Tente de novo." };
  }

  if (!user) {
    const guest = guestContact(formData);
    if ("error" in guest) return guest;
    const { data, error } = await supabase.rpc("book_without_login", {
      p_secret: serverSecret(),
      p_professional: String(formData.get("professional_id")),
      p_service: String(formData.get("service_id")),
      p_starts_at: startsAt,
      p_name: guest.name,
      p_phone: guest.phone,
    });
    if (error) return guestError(slug, error);
    after(deliverAll); // avisa o profissional no celular
    await rememberBookingToken(String(data));
    await rememberGuest(guest.name, guest.phone);
    redirect(`/${slug}/agendamento/${data}?novo=1`);
  }

  const contact = bookingContact(user, formData);
  const { data, error } = await supabase.rpc("book_as_guest", {
    p_professional: String(formData.get("professional_id")),
    p_service: String(formData.get("service_id")),
    p_starts_at: startsAt,
    p_name: contact.name,
    p_phone: contact.phone,
  });
  if (error) return { error: cleanError(error.message) };
  after(deliverAll); // avisa o profissional no celular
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
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const list = items.slice(0, 4).map((i) => ({
    professional_id: String(i.professional_id),
    service_id: String(i.service_id),
    starts_at: String(i.starts_at),
  }));
  // vários serviços na mesma visita só se o plano do salão libera
  const { data: salonRow } = await supabase.from("salons").select("id").eq("slug", slug).maybeSingle<{ id: string }>();
  if (salonRow && !(await salonFeatures(salonRow.id))("multi_servicos"))
    return { error: "Este salão agenda um serviço por vez. Escolha só um serviço." };

  if (!user) {
    // sem login: só nos salões que permitem
    const guest = guestContact(formData);
    if ("error" in guest) return guest;
    const { data, error } = await supabase.rpc("book_combo_without_login", {
      p_secret: serverSecret(),
      p_items: list,
      p_name: guest.name,
      p_phone: guest.phone,
    });
    if (error) return guestError(slug, error);
    const tokens = ((data ?? []) as string[]).map(String);
    if (!tokens.length) return { error: "Não foi possível marcar. Tente de novo." };
    after(deliverAll);
    await rememberBookingToken(tokens);
    await rememberGuest(guest.name, guest.phone);
    redirect(`/${slug}/agendamento/${tokens[0]}?novo=1`);
  }

  const contact = bookingContact(user, formData);
  const { data, error } = await supabase.rpc("book_combo_as_guest", {
    p_items: list,
    p_name: contact.name,
    p_phone: contact.phone,
  });
  if (error) return { error: cleanError(error.message) };
  const tokens = ((data ?? []) as string[]).map(String);
  if (!tokens.length) return { error: "Não foi possível marcar. Tente de novo." };
  after(deliverAll); // avisa o profissional no celular
  await rememberBookingToken(tokens);
  {
    await claimTokens(supabase, tokens);
    // conta ainda sem WhatsApp: fica com o número usado neste agendamento
    const phone = cleanPhone(formData.get("phone"));
    if (!accountPhone(user.user_metadata) && isValidPhone(phone)) {
      await supabase.auth.updateUser({ data: { phone } });
    }
  }
  redirect(`/${slug}/agendamento/${tokens[0]}?novo=1`);
}

/** Nome e WhatsApp digitados por quem agenda sem conta. */
function guestContact(formData: FormData): { name: string; phone: string } | { error: string } {
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  const phone = cleanPhone(formData.get("phone"));
  if (name.length < 2) return { error: "Informe seu nome." };
  if (!isValidPhone(phone)) return { error: "Informe seu WhatsApp com DDD, ex.: 11 99999-9999." };
  return { name: name.slice(0, 80), phone };
}

/** Salão que pede conta (ou servidor sem o segredo): manda para o login. */
function guestError(slug: string, error: { message: string; code?: string }): BookState {
  const msg = cleanError(error.message);
  if (/entre na sua conta/i.test(msg)) {
    redirect(`/entrar?aba=cliente&next=${encodeURIComponent(`/${slug}/agendar`)}`);
  }
  if (error.code === "PGRST202" || /forbidden/i.test(msg)) {
    return { error: "O agendamento sem cadastro ainda não está pronto neste salão. Entre na sua conta para agendar." };
  }
  return { error: msg };
}

export type WaitlistState = { error?: string; token?: string; day?: string };

/** Entra na lista de espera de um dia cheio. */
export async function joinWaitlistAction(_: WaitlistState, formData: FormData): Promise<WaitlistState> {
  const day = String(formData.get("day") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "Escolha o dia." };
  const supabase = await createClient();
  const professional = String(formData.get("professional_id") ?? "");
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const contact = bookingContact(user, formData);
  const { data, error } = await supabase.rpc("join_waitlist", {
    p_salon: String(formData.get("salon_id")),
    p_service: String(formData.get("service_id")),
    p_professional: formData.get("any_professional") === "on" || !professional ? null : professional,
    p_day: day,
    p_name: contact.name,
    p_phone: contact.phone,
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
