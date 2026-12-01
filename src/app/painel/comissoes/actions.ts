"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parsePriceToCents } from "@/lib/parse";
import { requireOwner } from "@/lib/session";
import { isValidDay } from "@/lib/time";

const pctOf = (v: FormDataEntryValue | null) => {
  const raw = String(v ?? "").replace(",", ".").trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : NaN;
};
const centsOf = (v: FormDataEntryValue | null) => (String(v ?? "").trim() ? parsePriceToCents(v) : null);

/** Regra de comissão do profissional (padrão + exceções por serviço). */
export async function saveCommissionRules(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const salonId = membership.salon.id;
  const id = String(formData.get("professional_id") ?? "");
  const back = (q: string): never => redirect(`/painel/profissionais/${id}?${q}#comissao`);
  const fail = (m: string): never => back(`erro=${encodeURIComponent(m)}`);

  const { data: pro } = await supabase.from("professionals").select("id").eq("id", id).eq("salon_id", salonId).maybeSingle();
  if (!pro) fail("Profissional não encontrado.");

  const mode = formData.get("mode") === "fixed" ? "fixed" : formData.get("mode") === "pct" ? "pct" : "none";
  const pct = pctOf(formData.get("pct"));
  const fixed = centsOf(formData.get("fixed"));
  const productPct = pctOf(formData.get("product_pct"));
  if (Number.isNaN(pct) || Number.isNaN(productPct)) fail("A porcentagem deve ser de 0 a 100.");
  if (Number.isNaN(fixed)) fail("Valor fixo inválido.");

  if (mode === "none") {
    await supabase.from("professional_commissions").delete().eq("professional_id", id);
  } else {
    if (mode === "pct" && pct == null) fail("Informe a porcentagem da comissão.");
    if (mode === "fixed" && fixed == null) fail("Informe o valor fixo por atendimento.");
    const { error } = await supabase.from("professional_commissions").upsert({
      professional_id: id,
      salon_id: salonId,
      mode,
      pct: mode === "pct" ? pct : null,
      fixed_cents: mode === "fixed" ? fixed : null,
      product_pct: productPct,
      updated_at: new Date().toISOString(),
    });
    if (error) fail(error.message);
  }

  // Exceções por serviço
  const serviceIds = formData.getAll("svc").map(String);
  const keep: { professional_id: string; service_id: string; salon_id: string; mode: string; pct: number | null; fixed_cents: number | null }[] = [];
  for (const sid of serviceIds) {
    const m = String(formData.get(`svc_mode_${sid}`) ?? "");
    if (m !== "pct" && m !== "fixed") continue;
    const v = formData.get(`svc_value_${sid}`);
    const p = m === "pct" ? pctOf(v) : null;
    const f = m === "fixed" ? centsOf(v) : null;
    if ((m === "pct" && (p == null || Number.isNaN(p))) || (m === "fixed" && (f == null || Number.isNaN(f))))
      fail("Confira os valores das exceções por serviço.");
    keep.push({ professional_id: id, service_id: sid, salon_id: salonId, mode: m, pct: p, fixed_cents: f });
  }
  const drop = serviceIds.filter((sid) => !keep.some((k) => k.service_id === sid));
  if (drop.length)
    await supabase.from("service_commissions").delete().eq("professional_id", id).in("service_id", drop);
  if (keep.length) {
    const { error } = await supabase
      .from("service_commissions")
      .upsert(keep.map((k) => ({ ...k, updated_at: new Date().toISOString() })));
    if (error) fail(error.message);
  }

  revalidatePath(`/painel/profissionais/${id}`);
  revalidatePath("/painel/comissoes");
  back("ok=comissao");
}

/** Registra um pagamento de comissão ao profissional. */
export async function addPayout(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const id = String(formData.get("professional_id") ?? "");
  const from = String(formData.get("de") ?? "");
  const to = String(formData.get("ate") ?? "");
  const ret = String(formData.get("ret") ?? "");
  const base = `/painel/comissoes/${id}?${ret}`;
  const amount = parsePriceToCents(formData.get("amount"));
  if (!isValidDay(from) || !isValidDay(to)) redirect(`${base}&erro=${encodeURIComponent("Período inválido.")}`);
  if (!amount || Number.isNaN(amount))
    redirect(`${base}&erro=${encodeURIComponent("Informe o valor pago.")}`);
  const { error } = await supabase.from("commission_payouts").insert({
    salon_id: membership.salon.id,
    professional_id: id,
    period_from: from,
    period_to: to,
    amount_cents: amount,
    method: String(formData.get("method") ?? "").trim().slice(0, 40) || null,
    note: String(formData.get("note") ?? "").trim().slice(0, 300) || null,
  });
  if (error) redirect(`${base}&erro=${encodeURIComponent(error.message)}`);
  revalidatePath("/painel/comissoes");
  redirect(`${base}&ok=pago`);
}

export async function deletePayout(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const id = String(formData.get("professional_id") ?? "");
  const ret = String(formData.get("ret") ?? "");
  await supabase
    .from("commission_payouts")
    .delete()
    .eq("id", String(formData.get("payout_id") ?? ""))
    .eq("salon_id", membership.salon.id);
  revalidatePath("/painel/comissoes");
  redirect(`/painel/comissoes/${id}?${ret}&ok=desfeito`);
}
