"use server";

import { accountPhone } from "@/lib/phone";
import { after } from "next/server";
import { redirect } from "next/navigation";
import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@/lib/supabase/server";
import { claimTokens, rememberBookingToken } from "@/lib/client-area";
import { deliverPushes } from "@/lib/push";
import {
  ASSISTANT_DAILY_LIMIT,
  assistantConfigured,
  cleanHistory,
  runAssistant,
  salonHasAssistant,
  type AssistantSalon,
  type Proposal,
} from "@/lib/assistant";

export type AskResult = { reply?: string; proposal?: Proposal | null; error?: string };

export async function askAssistant(slug: string, rawHistory: unknown): Promise<AskResult> {
  if (!assistantConfigured()) return { error: "O assistente ainda não foi ligado neste sistema." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Entre na sua conta para conversar com o assistente." };

  const { data: salon } = await supabase
    .from("salons")
    .select("*") // "*" para não quebrar se faltar alguma coluna opcional (comodidades)
    .eq("slug", slug)
    .maybeSingle<AssistantSalon>();
  if (!salon) return { error: "Salão não encontrado." };
  if (!(await salonHasAssistant(supabase, salon.id))) {
    return { error: "Este salão ainda não tem o assistente. Use a tela de agendamento." };
  }

  const history = cleanHistory(rawHistory);
  if (!history.length || history[history.length - 1].role !== "user") return { error: "Escreva sua mensagem." };

  const { data: allowed, error: tickError } = await supabase.rpc("assistant_tick", {
    p_salon: salon.id,
    p_limit: ASSISTANT_DAILY_LIMIT,
  });
  // sem a tabela de uso no banco o assistente funciona, só sem limite diário
  if (!tickError && allowed === false) {
    return { error: "Você chegou ao limite de mensagens de hoje. Use a tela de agendamento ou volte amanhã." };
  }

  const metaName = user.user_metadata?.name ? String(user.user_metadata.name) : null;
  try {
    const { reply, proposal } = await runAssistant({ supabase, salon, clientName: metaName, history });
    return { reply, proposal };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return { error: "Muita gente usando agora. Tente de novo em instantes." };
    if (e instanceof Anthropic.AuthenticationError) return { error: "O assistente está fora do ar. Avise o salão." };
    return { error: "O assistente não respondeu. Tente de novo." };
  }
}

export type ConfirmState = { error?: string };

function cleanError(message: string) {
  return message.replace(/^.*?ERROR:\s*/, "");
}

/** O cliente tocou em Confirmar no cartão que a IA mostrou. */
export async function confirmAssistantBooking(_: ConfirmState, formData: FormData): Promise<ConfirmState> {
  const slug = String(formData.get("slug") ?? "");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/entrar?aba=cliente&next=${encodeURIComponent(`/${slug}/assistente`)}`);

  const { data: salon } = await supabase.from("salons").select("id").eq("slug", slug).maybeSingle<{ id: string }>();
  if (!salon) return { error: "Salão não encontrado." };

  // nome e telefone da conta (ou do cadastro no salão)
  const { data: rows } = await supabase
    .from("clients")
    .select("name, phone, salon_id")
    .eq("user_id", user.id)
    .limit(20)
    .returns<{ name: string | null; phone: string; salon_id: string }[]>();
  const row = (rows ?? []).find((r) => r.salon_id === salon.id) ?? rows?.[0];
  const name = String(user.user_metadata?.name ?? row?.name ?? formData.get("name") ?? "").trim();
  // sempre o WhatsApp da conta; o do cadastro no salão só se a conta ainda não tem
  const phone = String(accountPhone(user.user_metadata) ?? row?.phone ?? formData.get("phone") ?? "")
    .replace(/\D/g, "")
    .replace(/^55(?=\d{10,11}$)/, "");
  if (!name) return { error: "Informe seu nome." };
  if (phone.length < 10) return { error: "Informe seu WhatsApp com DDD." };

  const { data, error } = await supabase.rpc("book_as_guest", {
    p_professional: String(formData.get("professional_id")),
    p_service: String(formData.get("service_id")),
    p_starts_at: String(formData.get("starts_at")),
    p_name: name,
    p_phone: phone,
  });
  if (error) return { error: cleanError(error.message) };
  after(deliverPushes); // avisa o profissional no celular
  await rememberBookingToken(String(data));
  await claimTokens(supabase, [String(data)]);
  redirect(`/${slug}/agendamento/${data}?novo=1`);
}
