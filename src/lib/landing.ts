import type { SupabaseClient, User } from "@supabase/supabase-js";

/**
 * Login único: para onde cada conta vai quando entra sem um destino definido.
 * Administrador -> /admin; dono ou profissional (ou quem pediu para entrar numa equipe) -> /painel;
 * os demais são clientes -> /minha-conta.
 */
export async function homeFor(supabase: SupabaseClient, user: Pick<User, "id"> | null): Promise<string> {
  if (!user) return "/entrar";
  const [{ data: admin }, { count: members }, { count: requests }] = await Promise.all([
    supabase.rpc("is_platform_admin"),
    supabase.from("salon_members").select("salon_id", { count: "exact", head: true }).eq("user_id", user.id),
    supabase
      .from("salon_join_requests")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("status", "pending"),
  ]);
  if (members) return "/painel";
  if (admin) return "/admin";
  if (requests) return "/painel";
  return "/minha-conta";
}
