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

export type EditAppointmentState = { error?: string };

/** Altera um agendamento pela agenda: profissional, serviço, dia, horário e observação. */
export async function updateAppointment(
  _: EditAppointmentState,
  formData: FormData,
): Promise<EditAppointmentState> {
  const { supabase, membership } = await requireSalon();
  const id = String(formData.get("id") ?? "");
  const pro = String(formData.get("professional_id") ?? "");
  const service = String(formData.get("service_id") ?? "");
  const day = String(formData.get("day") ?? "");
  const time = String(formData.get("time") ?? "");
  const notes = String(formData.get("notes") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) return { error: "Escolha o dia e o horário." };

  const { data: appt } = await supabase
    .from("appointments")
    .select("id, salon_id, professional_id, service_id, starts_at, ends_at, price_cents, status")
    .eq("id", id)
    .maybeSingle<{
      id: string;
      salon_id: string;
      professional_id: string;
      service_id: string;
      starts_at: string;
      ends_at: string;
      price_cents: number;
      status: string;
    }>();
  if (!appt || appt.salon_id !== membership.salon.id) return { error: "Agendamento não encontrado." };
  if (appt.status === "cancelled") return { error: "Este horário foi desmarcado e não pode ser alterado." };
  // quem não gerencia a agenda da equipe só mexe nos próprios horários
  const team = membership.role === "owner" || (membership.permissions ?? []).includes("agenda_equipe");
  if (!team && (appt.professional_id !== membership.professional_id || pro !== membership.professional_id))
    return { error: "Você só pode mexer na sua própria agenda." };

  const sameService = pro === appt.professional_id && service === appt.service_id;
  let minutes = Math.round((Date.parse(appt.ends_at) - Date.parse(appt.starts_at)) / 60_000);
  let price = appt.price_cents;
  if (!sameService) {
    const [{ data: svc }, { data: ps }] = await Promise.all([
      supabase
        .from("services")
        .select("duration_min, price_cents")
        .eq("id", service)
        .eq("salon_id", membership.salon.id)
        .maybeSingle<{ duration_min: number; price_cents: number }>(),
      supabase
        .from("professional_services")
        .select("duration_min, price_cents")
        .eq("professional_id", pro)
        .eq("service_id", service)
        .maybeSingle<{ duration_min: number | null; price_cents: number | null }>(),
    ]);
    if (!svc) return { error: "Serviço não encontrado." };
    minutes = ps?.duration_min ?? svc.duration_min;
    price = ps?.price_cents ?? svc.price_cents;
  }
  const start = zonedToDate(day, time, membership.salon.timezone);
  const changes = {
    professional_id: pro,
    service_id: service,
    starts_at: start.toISOString(),
    ends_at: new Date(start.getTime() + minutes * 60_000).toISOString(),
    price_cents: price,
    notes: notes || null,
  };
  // mudou o horário: os lembretes ao cliente e a confirmação valem de novo para o novo horário
  const moved = start.toISOString() !== new Date(appt.starts_at).toISOString();
  let { error } = await supabase
    .from("appointments")
    .update(moved ? { ...changes, reminder_24h_at: null, reminder_2h_at: null, client_confirmed_at: null } : changes)
    .eq("id", id);
  // banco sem as colunas dos lembretes (SQL das automações não rodou): salva só o essencial
  if (error && moved && (error.code === "42703" || error.code === "PGRST204"))
    ({ error } = await supabase.from("appointments").update(changes).eq("id", id));
  if (error)
    return {
      error:
        error.code === "23P01"
          ? "Já existe um horário marcado nesse período para este profissional."
          : error.message,
    };

  revalidatePath("/painel/agenda");
  const back = new URL(safeReturn(formData.get("return_to")), "http://x");
  back.searchParams.set("data", day);
  back.searchParams.delete("abrir");
  back.searchParams.set("ok", "editado");
  redirect(`${back.pathname}${back.search}`);
}

/** Valor digitado em R$ para centavos. Aceita "35", "35,50", "1.234,50" e "35.50". Vazio = null, inválido = NaN. */
function parsePrice(v: FormDataEntryValue | null): number | null {
  let raw = String(v ?? "").trim().replace(/[R$\s]/g, "");
  if (!raw) return null;
  if (raw.includes(",")) raw = raw.replace(/\./g, "").replace(",", ".");
  const cents = Math.round(Number(raw) * 100);
  return Number.isFinite(cents) && cents >= 0 ? cents : NaN;
}

export type WalkInState = { error?: string };

/**
 * Lança um cliente encaixe: atendimento combinado direto com o profissional,
 * sem horário marcado. Já entra como atendido e não ocupa vaga do link.
 */
export async function logWalkIn(_: WalkInState, formData: FormData): Promise<WalkInState> {
  const { supabase } = await requireSalon();
  const day = String(formData.get("day") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "Escolha o dia." };
  if (!String(formData.get("phone") ?? "").trim())
    return { error: "Escolha um cliente da lista ou cadastre um novo." };
  const price = parsePrice(formData.get("price"));
  if (Number.isNaN(price)) return { error: "Valor inválido." };

  const { data: walkInId, error } = await supabase.rpc("log_walk_in", {
    p_professional: String(formData.get("professional_id")),
    p_service: String(formData.get("service_id")),
    p_day: day,
    p_name: String(formData.get("name") ?? ""),
    p_phone: String(formData.get("phone") ?? ""),
    p_price_cents: price,
    p_notes: String(formData.get("notes") ?? ""),
  });
  if (error)
    return {
      error:
        error.code === "PGRST202"
          ? "Falta rodar o SQL do encaixe no banco (cliente_encaixe.sql)."
          : error.message,
    };

  revalidatePath("/painel/agenda");
  // já abre a janelinha da baixa do pagamento (pode pular)
  redirect(`/painel/agenda?data=${day}&ok=encaixe${typeof walkInId === "string" ? `&baixa=${walkInId}` : ""}`);
}

/** Apaga um encaixe lançado errado. */
export async function removeWalkIn(formData: FormData) {
  const { supabase } = await requireSalon();
  const returnTo = safeReturn(formData.get("return_to"));
  const { error } = await supabase.rpc("remove_walk_in", { p_appointment: String(formData.get("id") ?? "") });
  if (error) back(returnTo, "erro=" + encodeURIComponent(error.message));
  revalidatePath("/painel/agenda");
  back(returnTo, "ok=encaixe_apagado");
}

export type AddServiceState = { error?: string };

/**
 * Acrescenta um serviço num atendimento já marcado (ex.: marcou só corte e
 * pediu barba na hora). Pode ser feito dentro do mesmo horário ou estender.
 */
export async function addServiceToAppointment(_: AddServiceState, formData: FormData): Promise<AddServiceState> {
  const { supabase } = await requireSalon();
  const id = String(formData.get("id") ?? "");
  const service = String(formData.get("service_id") ?? "");
  if (!service) return { error: "Escolha o serviço." };
  const price = parsePrice(formData.get("price"));
  if (Number.isNaN(price)) return { error: "Valor inválido." };

  const { error } = await supabase.rpc("add_service_to_appointment", {
    p_appointment: id,
    p_service: service,
    p_inside: String(formData.get("modo") ?? "dentro") !== "estender",
    p_price_cents: price,
  });
  if (error)
    return {
      error:
        error.code === "PGRST202"
          ? "Falta rodar o SQL no banco (acrescentar_servico.sql)."
          : error.message,
    };

  revalidatePath("/painel/agenda");
  const back = new URL(safeReturn(formData.get("return_to")), "http://x");
  back.searchParams.set("ok", "servico_extra");
  redirect(`${back.pathname}${back.search}`);
}

/** Tira um serviço acrescentado por engano. */
export async function removeAddedService(formData: FormData) {
  const { supabase } = await requireSalon();
  const returnTo = safeReturn(formData.get("return_to"));
  const { error } = await supabase.rpc("remove_added_service", { p_appointment: String(formData.get("id") ?? "") });
  if (error) back(returnTo, "erro=" + encodeURIComponent(error.message));
  revalidatePath("/painel/agenda");
  back(returnTo, "ok=servico_tirado");
}

export type PaymentState = { error?: string };

const PAY_KEYS = ["dinheiro", "pix", "debito", "credito"];
const pickMethod = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "");
  return PAY_KEYS.includes(s) ? s : null;
};
const missingPaymentsSql = (code?: string) => code === "PGRST202" || code === "42883" || code === "42P01";

/**
 * Dá baixa no atendimento (ou corrige a baixa): valor dos serviços (travado),
 * desconto à parte, forma de pagamento (uma ou duas) e caixinha do profissional.
 * O atendimento fica como atendido.
 */
export async function registerPayment(_: PaymentState, formData: FormData): Promise<PaymentState> {
  const { supabase } = await requireSalon();
  const id = String(formData.get("id") ?? "");
  const returnTo = safeReturn(formData.get("return_to"));
  const free = String(formData.get("free") ?? "");
  const freeReason = ["pacote", "cortesia", "outro"].includes(free) ? free : null;

  let discount = 0;
  let pct: number | null = null;
  if (!freeReason && formData.get("has_discount") === "1") {
    const services = Number(formData.get("services_cents") ?? 0);
    if (String(formData.get("discount_mode")) === "pct") {
      const raw = String(formData.get("discount_pct") ?? "").replace(",", ".").trim();
      pct = raw ? Number(raw) : 0;
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) return { error: "Desconto em % precisa ser de 0 a 100." };
      discount = Math.round((services * pct) / 100);
      if (!pct) pct = null;
    } else {
      discount = parsePrice(formData.get("discount_value")) ?? 0;
      if (Number.isNaN(discount)) return { error: "Valor do desconto inválido." };
    }
  }
  let amount2 = 0;
  const method2 = formData.get("split") === "1" ? pickMethod(formData.get("method2")) : null;
  if (method2) {
    amount2 = parsePrice(formData.get("amount2")) ?? 0;
    if (Number.isNaN(amount2)) return { error: "Valor da segunda forma inválido." };
  }
  const tip = parsePrice(formData.get("tip")) ?? 0;
  if (Number.isNaN(tip)) return { error: "Valor da caixinha inválido." };
  if (formData.get("payout_done") === "1" && formData.get("payout_ok") !== "1")
    return { error: "A comissão deste período já foi paga. Marque a confirmação para salvar." };

  const { error } = await supabase.rpc("register_payment", {
    p_appointment: id,
    p_discount_cents: discount,
    p_discount_pct: pct,
    p_discount_reason: String(formData.get("discount_reason") ?? ""),
    p_method1: freeReason ? null : pickMethod(formData.get("method1")),
    p_method2: freeReason ? null : method2,
    p_amount2_cents: amount2,
    p_tip_cents: tip,
    p_tip_method: tip > 0 ? pickMethod(formData.get("tip_method")) : null,
    p_free_reason: freeReason,
    p_note: String(formData.get("note") ?? ""),
  });
  if (error)
    return {
      error: missingPaymentsSql(error.code)
        ? "Falta rodar o SQL da baixa no banco (baixa_pagamento_caixinha.sql)."
        : error.message,
    };
  revalidatePath("/painel", "layout");
  back(returnTo, "ok=baixa");
}

/** Pular: marca como atendido e deixa a baixa para depois (fica "sem baixa"). */
export async function skipPayment(formData: FormData) {
  const { supabase } = await requireSalon();
  const id = String(formData.get("id") ?? "");
  const returnTo = safeReturn(formData.get("return_to"));
  const { error } = await supabase.rpc("skip_payment", { p_appointment: id });
  if (error) {
    // banco sem o SQL da baixa: só marca atendido, como antes
    if (!missingPaymentsSql(error.code)) back(returnTo, `erro=${encodeURIComponent(error.message)}`);
    const { error: e2 } = await supabase.from("appointments").update({ status: "completed" }).eq("id", id);
    if (e2) back(returnTo, `erro=${encodeURIComponent(e2.message)}`);
  }
  revalidatePath("/painel", "layout");
  redirect(returnTo);
}

/** Desfaz a baixa: o atendimento continua atendido e volta a ficar "sem baixa". */
export async function removePayment(formData: FormData) {
  const { supabase } = await requireSalon();
  const returnTo = safeReturn(formData.get("return_to"));
  const { error } = await supabase.rpc("remove_payment", { p_appointment: String(formData.get("id") ?? "") });
  if (error) back(returnTo, `erro=${encodeURIComponent(error.message)}`);
  revalidatePath("/painel", "layout");
  back(returnTo, "ok=baixa_desfeita");
}

export type BulkPaymentState = { error?: string; failed?: { id: string; error: string }[]; done?: number };

/**
 * Baixa em massa: vários atendimentos de uma vez, todos na mesma forma de pagamento,
 * pelo valor cheio (sem desconto nem caixinha). Cada um passa pelas mesmas regras
 * da baixa normal (register_payment); os que falharem voltam com o motivo.
 */
export async function registerPaymentsBulk(_: BulkPaymentState, formData: FormData): Promise<BulkPaymentState> {
  const { supabase } = await requireSalon();
  const returnTo = safeReturn(formData.get("return_to"));
  const method = pickMethod(formData.get("method"));
  const ids = [...new Set(formData.getAll("ids").map(String).filter(Boolean))].slice(0, 300);
  if (!ids.length) return { error: "Selecione pelo menos um atendimento." };
  if (!method) return { error: "Escolha a forma de pagamento." };

  const failed: { id: string; error: string }[] = [];
  let done = 0;
  for (let i = 0; i < ids.length; i += 8) {
    const res = await Promise.all(
      ids.slice(i, i + 8).map((id) =>
        supabase.rpc("register_payment", {
          p_appointment: id,
          p_discount_cents: 0,
          p_method1: method,
          p_tip_cents: 0,
        }),
      ),
    );
    res.forEach(({ error }, k) => {
      if (!error) done += 1;
      else if (missingPaymentsSql(error.code)) failed.push({ id: ids[i + k], error: "Falta rodar o SQL da baixa." });
      else failed.push({ id: ids[i + k], error: error.message });
    });
  }
  revalidatePath("/painel", "layout");
  if (failed.length) return { done, failed };
  back(returnTo, `ok=baixa_massa&n=${done}`);
}
