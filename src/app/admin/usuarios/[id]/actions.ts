"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/session";

export type PrivateData = { error?: string; email?: string; phone?: string | null; client_phones?: { salon: string; phone: string }[] };

const clean = (m: string) => m.replace(/^.*?ERROR:\s*/, "");

/** Mostra os dados completos. Cada vez fica registrada no histórico da conta. */
export async function revealUser(_: PrivateData, formData: FormData): Promise<PrivateData> {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .rpc("admin_user_private", { p_user: String(formData.get("user_id") ?? "") })
    .maybeSingle<{ email: string; phone: string | null; client_phones: { salon: string; phone: string }[] }>();
  if (error) return { error: clean(error.message) };
  revalidatePath(`/admin/usuarios/${formData.get("user_id")}`);
  return data ?? { error: "Usuário não encontrado." };
}

export async function updateUser(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("user_id") ?? "");
  const { error } = await supabase.rpc("admin_update_user", {
    p_user: id,
    p_name: String(formData.get("name") ?? ""),
    p_phone: String(formData.get("phone") ?? ""),
    p_email: String(formData.get("email") ?? ""),
  });
  if (error) redirect(`/admin/usuarios/${id}?erro=${encodeURIComponent(clean(error.message))}`);
  revalidatePath("/admin", "layout");
  redirect(`/admin/usuarios/${id}?ok=1`);
}

export async function deleteUser(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("user_id") ?? "");
  const { error } = await supabase.rpc("admin_delete_user", { p_user: id, p_confirm: String(formData.get("confirm") ?? "") });
  if (error) redirect(`/admin/usuarios/${id}?erro=${encodeURIComponent(clean(error.message))}`);
  revalidatePath("/admin", "layout");
  redirect("/admin/usuarios?apagado=1");
}
