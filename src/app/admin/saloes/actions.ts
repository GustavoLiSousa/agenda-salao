"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CYCLES, LICENSE_STATUS } from "@/lib/license";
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

/** Taxa da plataforma (% sobre cada pagamento feito pelo app neste salão). */
export async function saveTakeRate(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("salon_id") ?? "");
  const pct = Number(String(formData.get("take_rate") ?? "").replace(",", "."));
  if (!Number.isFinite(pct) || pct < 0 || pct > 10) back(id, "erro=" + encodeURIComponent("Use uma taxa entre 0 e 10%."));
  const { error } = await supabase.rpc("admin_set_take_rate", { p_salon: id, p_pct: pct });
  if (error) back(id, "erro=" + encodeURIComponent(error.message));
  revalidatePath("/admin", "layout");
  back(id, "ok=taxa");
}
