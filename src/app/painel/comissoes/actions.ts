"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parsePriceToCents } from "@/lib/parse";
import { requireOwner } from "@/lib/session";
import { freezeCommissions } from "@/lib/commissions";
import { isValidDay } from "@/lib/time";

const pctOf = (v: FormDataEntryValue | null) => {
  const raw = String(v ?? "").replace(",", ".").trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : NaN;
};
const centsOf = (v: FormDataEntryValue | null) => (String(v ?? "").trim() ? parsePriceToCents(v) : null);

type RuleRow = { mode: "pct" | "fixed" | "mixed"; pct: number | null; fixed_cents: number | null };

/**
 * Lê uma regra a partir de dois campos: % e valor fixo.
 * Só % = porcentagem, só R$ = fixo, os dois = misto (fixo + %), nenhum = sem regra.
 */
function ruleOf(pctRaw: FormDataEntryValue | null, fixedRaw: FormDataEntryValue | null): RuleRow | null | "erro" {
  const pct = pctOf(pctRaw);
  const fixed = centsOf(fixedRaw);
  if (Number.isNaN(pct) || Number.isNaN(fixed)) return "erro";
  if (pct != null && fixed != null) return { mode: "mixed", pct, fixed_cents: fixed };
  if (pct != null) return { mode: "pct", pct, fixed_cents: null };
  if (fixed != null) return { mode: "fixed", pct: null, fixed_cents: fixed };
  return null;
}

/** Regra de comissão do profissional (padrão + exceções por serviço). */
export async function saveCommissionRules(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const salonId = membership.salon.id;
  const id = String(formData.get("professional_id") ?? "");
  const back = (q: string): never => redirect(`/painel/profissionais/${id}?${q}#comissao`);
  const fail = (m: string): never => back(`erro=${encodeURIComponent(m)}`);

  const { data: pro } = await supabase.from("professionals").select("id").eq("id", id).eq("salon_id", salonId).maybeSingle();
  if (!pro) fail("Profissional não encontrado.");

  const main = ruleOf(formData.get("pct"), formData.get("fixed"));
  const productPct = pctOf(formData.get("product_pct"));
  if (main === "erro" || Number.isNaN(productPct)) fail("Confira os valores: a porcentagem vai de 0 a 100.");

  // Exceções por serviço
  const serviceIds = formData.getAll("svc").map(String);
  const keep: (RuleRow & { professional_id: string; service_id: string; salon_id: string })[] = [];
  for (const sid of serviceIds) {
    const r = ruleOf(formData.get(`svc_pct_${sid}`), formData.get(`svc_fixed_${sid}`));
    if (r === "erro") fail("Confira os valores das exceções por serviço.");
    if (r && r !== "erro") keep.push({ professional_id: id, service_id: sid, salon_id: salonId, ...r });
  }

  // Antes de mudar: grava a comissão do que já terminou com a regra antiga.
  await freezeCommissions(supabase, salonId);

  const rule = main === "erro" ? null : main;
  if (!rule && productPct == null) {
    await supabase.from("professional_commissions").delete().eq("professional_id", id);
  } else {
    const { error } = await supabase.from("professional_commissions").upsert({
      professional_id: id,
      salon_id: salonId,
      mode: rule?.mode ?? null,
      pct: rule?.pct ?? null,
      fixed_cents: rule?.fixed_cents ?? null,
      product_pct: productPct,
      updated_at: new Date().toISOString(),
    });
    if (error) fail(error.message);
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

/** Regra da casa: padrão do salão, produtos, cortesia e regra por serviço para todos. */
export async function saveHouseRules(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const salonId = membership.salon.id;
  const back = (q: string): never => redirect(`/painel/comissoes/regras?${q}`);
  const fail = (m: string): never => back(`erro=${encodeURIComponent(m)}`);

  const main = ruleOf(formData.get("pct"), formData.get("fixed"));
  const productPct = pctOf(formData.get("product_pct"));
  const courtesy = centsOf(formData.get("courtesy"));
  if (main === "erro" || Number.isNaN(productPct)) fail("Confira os valores: a porcentagem vai de 0 a 100.");
  if (Number.isNaN(courtesy)) fail("Valor da cortesia inválido.");

  const serviceIds = formData.getAll("svc").map(String);
  const { data: owned } = serviceIds.length
    ? await supabase.from("services").select("id").eq("salon_id", salonId).in("id", serviceIds)
    : { data: [] as { id: string }[] };
  const ownedIds = new Set((owned ?? []).map((r) => r.id));
  const keep: (RuleRow & { service_id: string; salon_id: string })[] = [];
  for (const sid of serviceIds) {
    if (!ownedIds.has(sid)) continue;
    const r = ruleOf(formData.get(`svc_pct_${sid}`), formData.get(`svc_fixed_${sid}`));
    if (r === "erro") fail("Confira os valores das regras por serviço.");
    if (r && r !== "erro") keep.push({ service_id: sid, salon_id: salonId, ...r });
  }

  // Antes de mudar: grava a comissão do que já terminou com a regra antiga.
  await freezeCommissions(supabase, salonId);

  const rule = main === "erro" ? null : main;
  const { error } = await supabase.from("salon_commission_settings").upsert({
    salon_id: salonId,
    mode: rule?.mode ?? null,
    pct: rule?.pct ?? null,
    fixed_cents: rule?.fixed_cents ?? null,
    product_pct: productPct,
    product_base: formData.get("product_base") === "margin" ? "margin" : "price",
    courtesy_cents: courtesy ?? 0,
    updated_at: new Date().toISOString(),
  });
  if (error) fail(error.message);

  const drop = [...ownedIds].filter((sid) => !keep.some((k) => k.service_id === sid));
  if (drop.length) await supabase.from("house_service_commissions").delete().eq("salon_id", salonId).in("service_id", drop);
  if (keep.length) {
    const { error: e2 } = await supabase
      .from("house_service_commissions")
      .upsert(keep.map((k) => ({ ...k, updated_at: new Date().toISOString() })));
    if (e2) fail(e2.message);
  }

  revalidatePath("/painel/comissoes");
  back("ok=1");
}

/** Marca ou desmarca um atendimento como cortesia/permuta (sem cobrança, comissão da regra de cortesia). */
export async function toggleCourtesy(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const pro = String(formData.get("professional_id") ?? "");
  const ret = String(formData.get("ret") ?? "");
  const on = formData.get("on") === "1";
  const { error } = await supabase
    .from("appointments")
    .update({ courtesy: on })
    .eq("id", String(formData.get("appointment_id") ?? ""))
    .eq("salon_id", membership.salon.id);
  const base = `/painel/comissoes/${pro}?${ret}`;
  if (error) redirect(`${base}&erro=${encodeURIComponent(error.message)}`);
  revalidatePath("/painel/comissoes");
  redirect(`${base}&ok=${on ? "cortesia" : "sem_cortesia"}`);
}

/** Lança um vale/adiantamento, desconto ou bônus no extrato do profissional. */
export async function addAdjustment(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const id = String(formData.get("professional_id") ?? "");
  const ret = String(formData.get("ret") ?? "");
  const base = `/painel/comissoes/${id}?${ret}`;
  const day = String(formData.get("day") ?? "");
  const kind = String(formData.get("kind") ?? "");
  const amount = parsePriceToCents(formData.get("amount"));
  if (!isValidDay(day)) redirect(`${base}&erro=${encodeURIComponent("Data inválida.")}`);
  if (!["vale", "desconto", "bonus"].includes(kind)) redirect(`${base}&erro=${encodeURIComponent("Escolha o tipo.")}`);
  if (!amount || Number.isNaN(amount)) redirect(`${base}&erro=${encodeURIComponent("Informe o valor.")}`);
  const { error } = await supabase.from("commission_adjustments").insert({
    salon_id: membership.salon.id,
    professional_id: id,
    day,
    kind,
    amount_cents: amount,
    note: String(formData.get("note") ?? "").trim().slice(0, 300) || null,
  });
  if (error) redirect(`${base}&erro=${encodeURIComponent(error.message)}`);
  revalidatePath("/painel/comissoes");
  redirect(`${base}&ok=vale`);
}

export async function deleteAdjustment(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const id = String(formData.get("professional_id") ?? "");
  const ret = String(formData.get("ret") ?? "");
  await supabase
    .from("commission_adjustments")
    .delete()
    .eq("id", String(formData.get("adjustment_id") ?? ""))
    .eq("salon_id", membership.salon.id);
  revalidatePath("/painel/comissoes");
  redirect(`/painel/comissoes/${id}?${ret}&ok=vale_desfeito`);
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
