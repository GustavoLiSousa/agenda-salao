"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { deliverAll, runAutomations } from "@/lib/automations";
import { parseIntOrNull } from "@/lib/parse";
import { hasFeature } from "@/lib/plans";
import { getSalonPlan, requireOwner } from "@/lib/session";

const back = (q: string): never => redirect(`/painel/automacoes?${q}`);
const fail = (m: string): never => back(`erro=${encodeURIComponent(m.replace(/^.*?ERROR:\s*/, ""))}`);
const on = (f: FormData, k: string) => f.get(k) === "on";

/** Chave de cada automação -> recurso do plano. */
const AUTOMATION_FEATURE: Record<string, string> = {
  auto_reminders: "lembretes",
  auto_waitlist: "lista_espera",
  auto_return: "campanhas_retorno",
  auto_nps: "nps",
  auto_recovery: "carrinho_abandonado",
};

export async function saveAutomations(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const first = parseIntOrNull(formData.get("return_days_first")) ?? 30;
  const second = parseIntOrNull(formData.get("return_days_second"));
  if (first < 7 || first > 365) fail("O primeiro convite de retorno deve sair entre 7 e 365 dias.");
  if (second !== null && second <= first) fail("O segundo convite precisa ser depois do primeiro.");
  const google = String(formData.get("google_review_url") ?? "").trim();
  if (google && !/^https:\/\/\S+$/.test(google)) fail("O link do Google precisa começar com https://");
  const coupon = String(formData.get("return_coupon") ?? "").trim();
  if (coupon.length > 140) fail("O texto do cupom pode ter até 140 letras.");

  // o que o plano não libera fica como está (a tela mostra com cadeado)
  const plan = await getSalonPlan(membership.salon.id);
  const changes: Record<string, unknown> = {
    return_days_first: first,
    return_days_second: second,
    return_coupon: on(formData, "coupon_on") && coupon ? coupon : null,
    google_review_url: google || null,
  };
  for (const [col, feature] of Object.entries(AUTOMATION_FEATURE)) {
    if (hasFeature(plan, feature)) changes[col] = on(formData, col);
  }
  const { error } = await supabase.from("salons").update(changes).eq("id", membership.salon.id);
  if (error) {
    if (/column .* does not exist|schema cache/i.test(error.message)) {
      fail("As automações ainda não foram ativadas no banco. Rode o arquivo automacoes_clientes.sql no Supabase.");
    }
    fail(error.message);
  }
  revalidatePath("/painel", "layout");
  back("ok=1");
}

export async function saveWhatsAppLimit(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const limit = parseIntOrNull(formData.get("wa_monthly_limit"));
  if (limit === null || limit < 0 || limit > 100000) fail("O limite precisa ser um número entre 0 e 100.000.");
  const { error } = await supabase.from("salons").update({ wa_monthly_limit: limit }).eq("id", membership.salon.id);
  if (error) {
    if (/wa_monthly_limit|schema cache/i.test(error.message)) {
      fail("O limite de WhatsApp ainda não foi ativado no banco. Rode o arquivo fase8_limite_whatsapp.sql no Supabase.");
    }
    fail(error.message);
  }
  revalidatePath("/painel/automacoes");
  back("limite=1");
}

export async function saveWhatsApp(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const provider = String(formData.get("provider") ?? "");
  const t = (k: string) => String(formData.get(k) ?? "").trim();
  const config =
    provider === "zapi"
      ? { instance: t("instance"), token: t("token"), client_token: t("client_token") || undefined }
      : {
          phone_number_id: t("phone_number_id"),
          access_token: t("access_token"),
          template: t("template") || undefined,
          template_marketing: t("template_marketing") || undefined,
          language: t("language") || "pt_BR",
        };
  const { error } = await supabase.rpc("save_salon_whatsapp", {
    p_salon: membership.salon.id,
    p_provider: provider,
    p_config: config,
  });
  if (error) fail(error.message);
  back("wa=1");
}

export async function removeWhatsApp() {
  const { supabase, membership } = await requireOwner();
  const { error } = await supabase.rpc("remove_salon_whatsapp", { p_salon: membership.salon.id });
  if (error) fail(error.message);
  back("wa=0");
}

export async function sendWhatsAppTest(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const { error } = await supabase.rpc("queue_test_whatsapp", {
    p_salon: membership.salon.id,
    p_phone: String(formData.get("phone") ?? ""),
  });
  if (error) fail(error.message);
  after(deliverAll);
  back("teste=1");
}

export async function runNow() {
  await requireOwner();
  await runAutomations();
  back("rodou=1");
}

/** Atendente no WhatsApp: liga/desliga e guarda a chave secreta do app da Meta. */
export async function saveWhatsAppAgent(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const { error } = await supabase.rpc("save_whatsapp_agent", {
    p_salon: membership.salon.id,
    p_enabled: on(formData, "enabled"),
    p_app_secret: String(formData.get("app_secret") ?? "").trim().toLowerCase() || null,
  });
  if (error) {
    if (error.code === "PGRST202") fail("O atendente ainda não foi ativado no banco. Rode o arquivo de SQL indicado pelo suporte.");
    fail(error.message);
  }
  back(on(formData, "enabled") ? "ia=1" : "ia=0");
}
