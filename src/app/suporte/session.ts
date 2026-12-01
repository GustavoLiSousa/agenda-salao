import { redirect } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { requireUser } from "@/lib/session";

/**
 * Suporte é para qualquer conta (dono, profissional ou cliente).
 * Sem login vai para a entrada do cliente, que aceita qualquer conta e volta para cá.
 */
export async function requireSupportUser(next = "/suporte") {
  if (!isSupabaseConfigured()) redirect("/");
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) redirect(`/minha-conta/entrar?next=${encodeURIComponent(next)}`);
  return requireUser();
}
