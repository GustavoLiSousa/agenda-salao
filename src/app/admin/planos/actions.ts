"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { FEATURE_KEYS } from "@/lib/plans";
import { requireAdmin } from "@/lib/session";

const fail = (m: string): never => redirect(`/admin/planos?erro=${encodeURIComponent(m)}`);

function cents(raw: FormDataEntryValue | null, required: boolean) {
  const s = String(raw ?? "").replace(/[R$\s]/g, "");
  if (!s) return required ? fail("Preencha os valores do plano.") : null;
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) fail("Valor inválido. Ex.: 129,90");
  return Math.round(n * 100);
}

/** Salva preço, implantação, limite e recursos de um plano. */
export async function savePlan(formData: FormData) {
  const { supabase } = await requireAdmin();
  const key = String(formData.get("key") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 2) fail("Dê um nome ao plano.");
  const maxRaw = String(formData.get("max_professionals") ?? "").trim();
  const max = maxRaw ? Number(maxRaw) : null;
  if (max !== null && (!Number.isInteger(max) || max < 1 || max > 500)) fail("Limite de profissionais inválido.");
  const { error } = await supabase
    .from("plans")
    .update({
      name,
      tagline: String(formData.get("tagline") ?? "").trim().slice(0, 160) || null,
      price_month_cents: cents(formData.get("price_month"), true),
      price_year_cents: cents(formData.get("price_year"), false),
      setup_fee_cents: cents(formData.get("setup_fee"), false) ?? 0,
      setup_includes: String(formData.get("setup_includes") ?? "").trim().slice(0, 600) || null,
      max_professionals: max,
      features: formData.getAll("features").map(String).filter((k) => FEATURE_KEYS.includes(k)),
      highlight: formData.get("highlight") === "on",
      active: formData.get("active") === "on",
      updated_at: new Date().toISOString(),
    })
    .eq("key", key);
  if (error) fail(error.message);
  revalidatePath("/admin/planos");
  revalidatePath("/planos");
  redirect(`/admin/planos?plano=${encodeURIComponent(key)}&ok=${encodeURIComponent(name)}`);
}
