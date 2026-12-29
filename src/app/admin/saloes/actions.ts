"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CYCLES, LICENSE_STATUS } from "@/lib/license";
import { cleanPhone, isValidPhone } from "@/lib/phone";
import { FEATURE_KEYS } from "@/lib/plans";
import { requireAdmin } from "@/lib/session";

function back(id: string, q: string): never {
  redirect(`/admin/saloes/${id}?${q}`);
}

/** Converte "89,90" ou "89.90" ou "R$ 1.234,50" em centavos. Vazio = null. */
function toCents(raw: FormDataEntryValue | null): number | null | "invalido" {
  const s = String(raw ?? "").replace(/[R$\s]/g, "");
  if (!s) return null;
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return "invalido";
  return Math.round(n * 100);
}

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** Salva o WhatsApp do administrador que aparece na faixa de licença do dono. Vazio = sem botão. */
export async function savePlatformWhatsapp(formData: FormData) {
  const { supabase } = await requireAdmin();
  const phone = cleanPhone(formData.get("whatsapp"));
  const fail = (m: string): never => redirect(`/admin/saloes?erro=${encodeURIComponent(m)}`);
  if (phone && !isValidPhone(phone)) fail("Número inválido. Use o DDD e o número. Ex.: (11) 98888-7777");
  const { data, error } = await supabase
    .from("platform_settings")
    .update({ whatsapp: phone ? `55${phone}` : null, updated_at: new Date().toISOString() })
    .eq("id", true)
    .select("id");
  if (error || !data?.length) fail("Não consegui salvar. Confira se o arquivo whatsapp_do_adm.sql já rodou no Supabase.");
  revalidatePath("/painel", "layout");
  redirect("/admin/saloes?ok=whatsapp");
}

/** Salva valor, ciclo, vencimento, situação e observações da licença. */
export async function saveLicense(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("salon_id") ?? "");
  const price = toCents(formData.get("price"));
  const cycle = String(formData.get("cycle") ?? "mensal");
  const status = String(formData.get("status") ?? "teste");
  const due = String(formData.get("next_due") ?? "");
  if (price === "invalido") back(id, "erro=" + encodeURIComponent("Valor inválido. Ex.: 89,90"));
  if (!(cycle in CYCLES) || !(status in LICENSE_STATUS)) back(id, "erro=" + encodeURIComponent("Opção inválida."));
  if (due && !isDate(due)) back(id, "erro=" + encodeURIComponent("Data de vencimento inválida."));
  const { error } = await supabase.from("salon_licenses").upsert({
    salon_id: id,
    price_cents: price,
    cycle,
    status,
    next_due: due || null,
    notes: String(formData.get("notes") ?? "").trim().slice(0, 500) || null,
    updated_at: new Date().toISOString(),
  });
  if (error) back(id, "erro=" + encodeURIComponent(error.message));
  revalidatePath("/admin", "layout");
  back(id, "ok=licenca");
}

/** Libera, restringe ou bloqueia o salão. Só acontece por esta tela, nunca por vencimento. */
export async function setSalonAccess(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("salon_id") ?? "");
  const level = String(formData.get("level") ?? "");
  if (!["liberado", "restrito", "bloqueado"].includes(level)) back(id, "erro=" + encodeURIComponent("Opção inválida."));
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("salon_licenses")
    .upsert({ salon_id: id, access_level: level, access_changed_at: now, updated_at: now });
  if (error)
    back(id, "erro=" + encodeURIComponent("Não consegui mudar o acesso. Confira se o arquivo bloqueio_manual_salao.sql já rodou no Supabase."));
  revalidatePath("/admin", "layout");
  back(id, `ok=acesso-${level}`);
}

/** Registra um pagamento recebido e empurra o vencimento um ciclo para frente. */
export async function registerPayment(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("salon_id") ?? "");
  const amount = toCents(formData.get("amount"));
  const paidOn = String(formData.get("paid_on") ?? "");
  if (amount === null || amount === "invalido") back(id, "erro=" + encodeURIComponent("Digite o valor recebido. Ex.: 89,90"));
  if (!isDate(paidOn)) back(id, "erro=" + encodeURIComponent("Data do pagamento inválida."));
  const { error } = await supabase.rpc("admin_register_payment", {
    p_salon: id,
    p_amount_cents: amount,
    p_paid_on: paidOn,
    p_method: String(formData.get("method") ?? "").slice(0, 40),
    p_notes: String(formData.get("notes") ?? "").slice(0, 300),
  });
  if (error) back(id, "erro=" + encodeURIComponent(error.message));
  revalidatePath("/admin", "layout");
  back(id, "ok=pagamento");
}

/** Apaga um pagamento lançado errado (o vencimento não volta sozinho: ajuste na licença). */
export async function deletePayment(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("salon_id") ?? "");
  const { error } = await supabase.from("license_payments").delete().eq("id", String(formData.get("payment_id") ?? ""));
  if (error) back(id, "erro=" + encodeURIComponent(error.message));
  revalidatePath("/admin", "layout");
  back(id, "ok=apagado");
}

/** Plano do salão, implantação (valor, isenção, pagamento) e recursos extras. */
export async function savePlanAssignment(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("salon_id") ?? "");
  const planKey = String(formData.get("plan_key") ?? "") || null;
  const waived = formData.get("setup_waived") === "on";
  const fee = toCents(formData.get("setup_fee"));
  const paidOn = String(formData.get("setup_paid_on") ?? "");
  if (fee === "invalido") back(id, "erro=" + encodeURIComponent("Valor da implantação inválido."));
  if (paidOn && !isDate(paidOn)) back(id, "erro=" + encodeURIComponent("Data da implantação inválida."));
  const extras = formData.getAll("extra_features").map(String).filter((k) => FEATURE_KEYS.includes(k));

  const row: Record<string, unknown> = {
    salon_id: id,
    plan_key: planKey,
    extra_features: extras,
    setup_fee_cents: waived ? 0 : fee,
    setup_waived: waived,
    setup_paid_on: paidOn || null,
    updated_at: new Date().toISOString(),
  };
  // Escolheu o plano e a licença está sem valor: usa o preço do plano no ciclo atual.
  if (planKey && formData.get("use_plan_price") === "on") {
    const [{ data: plan }, { data: lic }] = await Promise.all([
      supabase.from("plans").select("price_month_cents, price_year_cents").eq("key", planKey).maybeSingle(),
      supabase.from("salon_licenses").select("cycle").eq("salon_id", id).maybeSingle(),
    ]);
    if (plan) {
      const cycle = lic?.cycle ?? "mensal";
      const months = cycle === "anual" ? 12 : cycle === "semestral" ? 6 : cycle === "trimestral" ? 3 : 1;
      row.price_cents =
        cycle === "anual" && plan.price_year_cents ? plan.price_year_cents : plan.price_month_cents * months;
    }
  }
  const { error } = await supabase.from("salon_licenses").upsert(row);
  if (error) back(id, "erro=" + encodeURIComponent(error.message));
  revalidatePath("/admin", "layout");
  back(id, "ok=plano");
}

/** Ativa (ou volta para pendente) o endereço próprio do salão. */
export async function setDomainStatus(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("salon_id") ?? "");
  const status = String(formData.get("status") ?? "");
  const { error } = await supabase.rpc("admin_set_domain_status", {
    p_salon: id,
    p_status: status === "ativo" ? "ativo" : "pendente",
  });
  if (error) back(id, "erro=" + encodeURIComponent(error.message));
  revalidatePath("/admin", "layout");
  back(id, status === "ativo" ? "ok=dominio" : "ok=dominio-pendente");
}
