"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parseIntOrNull, parsePriceToCents } from "@/lib/parse";
import { requireOwner, requirePermission } from "@/lib/session";
import { MOVEMENT_KINDS, type MovementKind } from "@/lib/stock";

const text = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max) || null;
const fail = (path: string, m: string): never => redirect(`${path}${path.includes("?") ? "&" : "?"}erro=${encodeURIComponent(m)}`);

/** Cria ou edita um produto. Na criação, a quantidade inicial vira uma entrada no histórico. */
export async function saveProduct(formData: FormData) {
  const { supabase, membership } = await requirePermission("estoque");
  const id = String(formData.get("id") ?? "") || null;
  const back = id ? `/painel/estoque/${id}` : "/painel/estoque";
  const name = text(formData.get("name"), 120);
  if (!name) fail(back, "Informe o nome do produto.");
  const price = parsePriceToCents(formData.get("price"));
  const cost = parsePriceToCents(formData.get("cost"));
  if (Number.isNaN(price) || Number.isNaN(cost)) fail(back, "Confira os valores em R$.");
  const min = Math.max(0, parseIntOrNull(formData.get("min_quantity")) ?? 0);

  const row = {
    name,
    brand: text(formData.get("brand"), 80),
    category: text(formData.get("category"), 60),
    sku: text(formData.get("sku"), 60),
    price_cents: price,
    cost_cents: cost,
    min_quantity: min,
    for_sale: formData.get("for_sale") === "on",
    updated_at: new Date().toISOString(),
  };

  if (id) {
    const { error } = await supabase
      .from("products")
      .update({ ...row, active: formData.get("active") === "on" })
      .eq("id", id)
      .eq("salon_id", membership.salon.id);
    if (error) fail(back, error.message);
    revalidatePath("/painel", "layout");
    redirect(`${back}?ok=salvo`);
  }

  const { data, error } = await supabase
    .from("products")
    .insert({ ...row, salon_id: membership.salon.id })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) fail(back, error?.message ?? "Erro ao salvar.");
  const initial = parseIntOrNull(formData.get("quantity")) ?? 0;
  if (initial > 0) {
    await supabase.from("stock_movements").insert({
      salon_id: membership.salon.id,
      product_id: data!.id,
      kind: "entrada",
      quantity: initial,
      unit_cost_cents: cost,
      note: "Estoque inicial",
    });
  }
  revalidatePath("/painel", "layout");
  redirect(`/painel/estoque/${data!.id}?ok=criado`);
}

/** Venda, entrada, uso no salão, perda ou contagem (ajuste para a quantidade real). */
export async function moveStock(formData: FormData) {
  const { supabase, membership } = await requirePermission("estoque");
  const id = String(formData.get("product_id") ?? "");
  const from = String(formData.get("from") ?? "") === "lista" ? "/painel/estoque" : `/painel/estoque/${id}`;
  const kind = String(formData.get("kind") ?? "") as MovementKind;
  if (!(kind in MOVEMENT_KINDS)) fail(from, "Escolha o tipo de movimentação.");
  const qty = parseIntOrNull(formData.get("quantity"));
  if (qty == null || qty < 0 || (kind !== "ajuste" && qty === 0)) fail(from, "Informe a quantidade.");

  const { data: p } = await supabase
    .from("products")
    .select("id, quantity, price_cents, cost_cents")
    .eq("id", id)
    .eq("salon_id", membership.salon.id)
    .maybeSingle<{ id: string; quantity: number; price_cents: number; cost_cents: number }>();
  if (!p) fail(from, "Produto não encontrado.");

  let delta = qty! * MOVEMENT_KINDS[kind].sign;
  if (kind === "ajuste") {
    delta = qty! - p!.quantity;
    if (delta === 0) redirect(`${from}?ok=igual`);
  }

  const priceRaw = String(formData.get("unit_price") ?? "").trim();
  const unit = priceRaw ? parsePriceToCents(priceRaw) : null;
  if (unit != null && Number.isNaN(unit)) fail(from, "Valor em R$ inválido.");

  const { error } = await supabase.from("stock_movements").insert({
    salon_id: membership.salon.id,
    product_id: id,
    kind,
    quantity: delta,
    unit_price_cents: kind === "venda" ? (unit ?? p!.price_cents) : null,
    unit_cost_cents: kind === "entrada" ? (unit ?? p!.cost_cents) : null,
    professional_id: kind === "venda" ? String(formData.get("professional_id") ?? "") || null : null,
    note: text(formData.get("note"), 300),
  });
  if (error) fail(from, error.message);
  revalidatePath("/painel", "layout");
  redirect(`${from}?ok=${kind}`);
}

/** Desfaz uma movimentação (o saldo volta). Só o dono. */
export async function undoMovement(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const id = String(formData.get("product_id") ?? "");
  const { error } = await supabase
    .from("stock_movements")
    .delete()
    .eq("id", String(formData.get("movement_id") ?? ""))
    .eq("salon_id", membership.salon.id);
  if (error) fail(`/painel/estoque/${id}`, error.message);
  revalidatePath("/painel", "layout");
  redirect(`/painel/estoque/${id}?ok=desfeito`);
}

export async function deleteProduct(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const id = String(formData.get("id") ?? "");
  const { error } = await supabase.from("products").delete().eq("id", id).eq("salon_id", membership.salon.id);
  if (error) fail(`/painel/estoque/${id}`, error.message);
  revalidatePath("/painel", "layout");
  redirect("/painel/estoque?ok=apagado");
}
