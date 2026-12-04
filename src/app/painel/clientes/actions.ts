"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parseIntOrNull, parsePriceToCents } from "@/lib/parse";
import { requireSalon } from "@/lib/session";
import { can } from "@/lib/permissions";
import { prefsFromForm } from "@/lib/preferences";

export async function saveClient(formData: FormData) {
  const { supabase, membership } = await requireSalon();
  const id = String(formData.get("id"));
  const back = (p: string): never => redirect(`/painel/clientes/${id}?aba=dados&${p}`);
  const canEdit = can(membership, "clientes_editar");

  const ret = parseIntOrNull(formData.get("return_every_days"));
  if (ret !== null && (ret < 1 || ret > 365))
    back("erro=" + encodeURIComponent("Frequência deve ser entre 1 e 365 dias."));
  const birthday = String(formData.get("birthday") ?? "") || null;

  const row: Record<string, unknown> = {
    notes: String(formData.get("notes") ?? "").trim() || null,
    return_every_days: ret,
    accepts_marketing: formData.get("accepts_marketing") === "on",
  };
  // nome, WhatsApp e aniversário: só o dono ou quem tem a permissão "Editar e excluir clientes"
  if (canEdit) {
    const name = String(formData.get("name") ?? "").trim();
    if (name.length < 2) back("erro=" + encodeURIComponent("Informe o nome do cliente."));
    row.name = name;
    row.birthday = birthday;
    if (formData.has("phone")) {
      let phone = String(formData.get("phone") ?? "").replace(/\D/g, "");
      if (!phone.startsWith("55")) phone = `55${phone}`;
      if (!/^55\d{10,11}$/.test(phone)) back("erro=" + encodeURIComponent("WhatsApp inválido. Use DDD + número."));
      row.phone = phone;
    }
  }
  const { error } = await supabase.from("clients").update(row).eq("id", id).eq("salon_id", membership.salon.id);
  if (error)
    back("erro=" + encodeURIComponent(error.code === "23505" ? "Já existe outro cliente com esse WhatsApp." : error.message));
  revalidatePath("/painel/clientes");
  back("ok=1");
}

/** Exclui o cliente e o histórico dele neste salão (dono ou permissão "clientes_editar"). */
export async function deleteClient(formData: FormData) {
  const { supabase, membership } = await requireSalon();
  const id = String(formData.get("id"));
  if (!can(membership, "clientes_editar")) redirect(`/painel/clientes/${id}?aba=dados&erro=${encodeURIComponent("Sem permissão para excluir.")}`);
  if (formData.get("confirm") !== "on")
    redirect(`/painel/clientes/${id}?aba=dados&erro=${encodeURIComponent("Marque a confirmação para excluir.")}`);
  const { error } = await supabase.rpc("delete_client", { p_client: id });
  if (error) {
    const msg = error.code === "PGRST202" ? "A exclusão ainda não foi ativada no banco (falta rodar o SQL)." : error.message;
    redirect(`/painel/clientes/${id}?aba=dados&erro=${encodeURIComponent(msg)}`);
  }
  revalidatePath("/painel/clientes");
  redirect("/painel/clientes?ok=excluido");
}

/** Cadastro manual (cliente que ainda não agendou pelo link). */
export async function createClientManual(formData: FormData) {
  const { supabase, membership } = await requireSalon();
  const fail = (m: string): never => redirect(`/painel/clientes?novo=1&erro=${encodeURIComponent(m)}`);
  let phone = String(formData.get("phone") ?? "").replace(/\D/g, "");
  if (!phone.startsWith("55")) phone = `55${phone}`;
  if (!/^55\d{10,11}$/.test(phone)) fail("Telefone inválido. Use DDD + número, ex.: 11 99999-9999.");
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 2) fail("Informe o nome do cliente.");
  const ret = parseIntOrNull(formData.get("return_every_days"));

  const { data, error } = await supabase
    .from("clients")
    .insert({
      salon_id: membership.salon.id,
      name,
      phone,
      birthday: String(formData.get("birthday") ?? "") || null,
      return_every_days: ret && ret > 0 && ret <= 365 ? ret : null,
    })
    .select("id")
    .single();
  if (error) fail(error.code === "23505" ? "Já existe um cliente com esse telefone." : error.message);
  revalidatePath("/painel/clientes");
  redirect(`/painel/clientes/${data!.id}?ok=novo`);
}

/** Atalho: só muda de quanto em quanto tempo o cliente deve voltar. */
export async function setReturnDays(formData: FormData) {
  const { supabase } = await requireSalon();
  const id = String(formData.get("id"));
  const ret = parseIntOrNull(formData.get("days"));
  await supabase
    .from("clients")
    .update({ return_every_days: ret && ret > 0 && ret <= 365 ? ret : null })
    .eq("id", id);
  revalidatePath(`/painel/clientes/${id}`);
  revalidatePath("/painel/clientes");
  redirect(`/painel/clientes/${id}?ok=retorno`);
}

// ---------------------------------------------------------------------
// Pacotes do cliente
// ---------------------------------------------------------------------
function backToClient(clientId: string, q: string): never {
  redirect(`/painel/clientes/${clientId}?aba=pacotes&${q}`);
}

export async function sellPackage(formData: FormData) {
  const { supabase } = await requireSalon();
  const clientId = String(formData.get("client_id"));
  const packageId = String(formData.get("package_id") ?? "");
  if (!packageId) backToClient(clientId, "erro=" + encodeURIComponent("Escolha o pacote."));
  const raw = String(formData.get("price") ?? "").trim();
  const price = raw ? parsePriceToCents(raw) : null;
  if (price !== null && Number.isNaN(price)) backToClient(clientId, "erro=" + encodeURIComponent("Valor inválido."));
  const { error } = await supabase.rpc("sell_package", {
    p_client: clientId,
    p_package: packageId,
    p_price_cents: price,
    p_notes: String(formData.get("notes") ?? ""),
  });
  if (error) backToClient(clientId, "erro=" + encodeURIComponent(error.message));
  revalidatePath(`/painel/clientes/${clientId}`);
  backToClient(clientId, "ok=pacote");
}

export async function registerPackageUse(formData: FormData) {
  const { supabase } = await requireSalon();
  const clientId = String(formData.get("client_id"));
  const { error } = await supabase.rpc("use_package", {
    p_client_package: String(formData.get("client_package_id")),
    p_service: String(formData.get("service_id")),
    p_appointment: String(formData.get("appointment_id") ?? "") || null,
  });
  const back = String(formData.get("back") ?? "");
  if (back.startsWith("/painel/")) {
    if (error) redirect(`${back}${back.includes("?") ? "&" : "?"}erro=${encodeURIComponent(error.message)}`);
    revalidatePath(back.split("?")[0]);
    redirect(back);
  }
  if (error) backToClient(clientId, "erro=" + encodeURIComponent(error.message));
  revalidatePath(`/painel/clientes/${clientId}`);
  backToClient(clientId, "ok=uso");
}

export async function undoPackageUse(formData: FormData) {
  const { supabase } = await requireSalon();
  const clientId = String(formData.get("client_id"));
  const { error } = await supabase.rpc("undo_package_use", { p_use: String(formData.get("use_id")) });
  if (error) backToClient(clientId, "erro=" + encodeURIComponent(error.message));
  revalidatePath(`/painel/clientes/${clientId}`);
  backToClient(clientId, "ok=desfeito");
}

export async function cancelClientPackage(formData: FormData) {
  const { supabase, membership } = await requireSalon();
  const clientId = String(formData.get("client_id"));
  if (membership.role !== "owner")
    backToClient(clientId, "erro=" + encodeURIComponent("Só o dono pode cancelar um pacote vendido."));
  const { error } = await supabase
    .from("client_packages")
    .update({ status: "cancelled" })
    .eq("id", String(formData.get("client_package_id")));
  if (error) backToClient(clientId, "erro=" + encodeURIComponent(error.message));
  revalidatePath(`/painel/clientes/${clientId}`);
  backToClient(clientId, "ok=cancelado");
}

/** Carteira de preferências (bebida, conversa, ar, alergias, sensibilidade). */
export async function saveClientPrefs(formData: FormData) {
  const { supabase } = await requireSalon();
  const id = String(formData.get("id"));
  const { error } = await supabase
    .from("clients")
    .update({ ...prefsFromForm(formData), prefs_updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) redirect(`/painel/clientes/${id}?aba=preferencias&erro=${encodeURIComponent(error.message)}`);
  revalidatePath(`/painel/clientes/${id}`);
  redirect(`/painel/clientes/${id}?ok=prefs`);
}
