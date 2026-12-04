"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parseIntOrNull, parsePriceToCents } from "@/lib/parse";
import { requireSalon } from "@/lib/session";
import { uploadImage } from "@/lib/upload";

function fail(message: string): never {
  redirect(`/painel/servicos?erro=${encodeURIComponent(message)}`);
}

export async function saveService(formData: FormData) {
  const { supabase, membership } = await requireSalon();
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const price_cents = parsePriceToCents(formData.get("price"));
  const duration_min = parseIntOrNull(formData.get("duration"));
  const return_every_days = parseIntOrNull(formData.get("return_every_days"));

  if (name.length < 2) fail("Informe o nome do serviço.");
  if (Number.isNaN(price_cents)) fail("Preço inválido. Exemplo: 45,00");
  if (!duration_min || duration_min < 5 || duration_min > 600)
    fail("Duração inválida. Use minutos, entre 5 e 600.");
  if (return_every_days !== null && return_every_days < 1)
    fail("O retorno precisa ser um número de dias maior que zero.");

  let image_url: string | null | undefined = undefined;
  try {
    image_url = await uploadImage(supabase, membership.salon.id, formData.get("image"), "servicos");
  } catch (e) {
    fail((e as Error).message);
  }
  if (!image_url) image_url = formData.get("remove_image") === "on" ? null : undefined;

  const row = {
    ...(image_url !== undefined ? { image_url } : {}),
    salon_id: membership.salon.id,
    name,
    category: String(formData.get("category") ?? "").trim() || null,
    description: String(formData.get("description") ?? "").trim() || null,
    price_cents,
    duration_min,
    return_every_days,
    prep_notes: String(formData.get("prep_notes") ?? "").trim().slice(0, 600) || null,
    prep_confirm: formData.get("prep_confirm") === "on",
  };

  const { data, error } = id
    ? await supabase.from("services").update(row).eq("id", id).select("id").single()
    : await supabase.from("services").insert(row).select("id").single();
  if (error) fail(error.message);

  // Novo serviço: já libera para todos os profissionais ativos
  if (!id && data) {
    const { data: pros } = await supabase
      .from("professionals")
      .select("id")
      .eq("salon_id", membership.salon.id)
      .eq("active", true);
    if (pros?.length) {
      await supabase
        .from("professional_services")
        .insert(pros.map((p) => ({ professional_id: p.id, service_id: data.id })));
    }
  }

  revalidatePath("/painel/servicos");
  redirect("/painel/servicos?ok=1");
}

export async function toggleService(formData: FormData) {
  const { supabase } = await requireSalon();
  const id = String(formData.get("id"));
  const active = formData.get("active") === "true";
  const { error } = await supabase.from("services").update({ active: !active }).eq("id", id);
  if (error) fail(error.message);
  revalidatePath("/painel/servicos");
}

/** Exclui o serviço. Se já foi usado em atendimentos, arquiva (o histórico continua certo). */
export async function deleteService(formData: FormData) {
  const { supabase, membership } = await requireSalon();
  const id = String(formData.get("id"));
  if (membership.role !== "owner") fail("Só o dono do salão pode excluir serviços.");

  const { count: future } = await supabase
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("service_id", id)
    .eq("status", "confirmed")
    .gt("starts_at", new Date().toISOString());
  if (future) fail(`Este serviço tem ${future} horário(s) marcado(s). Desmarque antes de excluir, ou só pause.`);

  const { count: history } = await supabase
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("service_id", id);

  // vendido em algum pacote: também só arquiva (o saldo do cliente continua certo)
  const { count: sold } = await supabase
    .from("client_package_items")
    .select("service_id", { count: "exact", head: true })
    .eq("service_id", id);

  const { error } = history || sold
    ? await supabase
        .from("services")
        .update({ active: false, archived_at: new Date().toISOString() })
        .eq("id", id)
    : await supabase.from("services").delete().eq("id", id);
  if (error) fail(error.message);

  revalidatePath("/painel/servicos");
  redirect("/painel/servicos?ok=excluido");
}

/** Ordem em que o cliente vê os serviços: grupos (categorias) e serviços dentro de cada grupo. */
async function loadOrder(supabase: Awaited<ReturnType<typeof requireSalon>>["supabase"], salonId: string) {
  const { data } = await supabase
    .from("services")
    .select("id, category, sort_order, name")
    .eq("salon_id", salonId)
    .is("archived_at", null)
    .order("sort_order")
    .order("name")
    .returns<{ id: string; category: string | null; sort_order: number; name: string }[]>();
  // junta por grupo, mantendo a ordem do primeiro serviço de cada grupo
  const groups = new Map<string, string[]>();
  for (const s of data ?? []) {
    const k = s.category?.trim() || "";
    groups.set(k, [...(groups.get(k) ?? []), s.id]);
  }
  return [...groups.entries()];
}

async function saveOrder(
  supabase: Awaited<ReturnType<typeof requireSalon>>["supabase"],
  groups: [string, string[]][],
) {
  const ids = groups.flatMap(([, list]) => list);
  await Promise.all(ids.map((id, i) => supabase.from("services").update({ sort_order: (i + 1) * 10 }).eq("id", id)));
}

/** Sobe ou desce um serviço dentro do grupo dele. */
export async function moveService(formData: FormData) {
  const { supabase, membership } = await requireSalon();
  const id = String(formData.get("id"));
  const dir = formData.get("dir") === "up" ? -1 : 1;
  const groups = await loadOrder(supabase, membership.salon.id);
  for (const [, list] of groups) {
    const i = list.indexOf(id);
    if (i < 0) continue;
    const j = i + dir;
    if (j < 0 || j >= list.length) break;
    [list[i], list[j]] = [list[j], list[i]];
    break;
  }
  await saveOrder(supabase, groups);
  revalidatePath("/painel/servicos");
  revalidatePath(`/${membership.salon.slug}`);
}

/** Sobe ou desce um grupo (categoria) inteiro. */
export async function moveCategory(formData: FormData) {
  const { supabase, membership } = await requireSalon();
  const cat = String(formData.get("category") ?? "");
  const dir = formData.get("dir") === "up" ? -1 : 1;
  const groups = await loadOrder(supabase, membership.salon.id);
  const i = groups.findIndex(([k]) => k === cat);
  const j = i + dir;
  if (i >= 0 && j >= 0 && j < groups.length) [groups[i], groups[j]] = [groups[j], groups[i]];
  await saveOrder(supabase, groups);
  revalidatePath("/painel/servicos");
  revalidatePath(`/${membership.salon.slug}`);
}
