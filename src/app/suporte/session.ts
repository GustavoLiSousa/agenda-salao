import { redirect } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { hasFeature } from "@/lib/plans";
import { getSalonPlan, requireUser } from "@/lib/session";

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

/**
 * O que o plano do salão libera no suporte. Cliente (sem salão) sempre abre
 * chamado; quem trabalha num salão segue o plano daquele salão.
 */
export async function supportAccess(salonId: string | null | undefined) {
  if (!salonId) return { tickets: true, priority: false };
  const plan = await getSalonPlan(salonId);
  return { tickets: hasFeature(plan, "suporte_chamados"), priority: !!plan?.plan_key && hasFeature(plan, "suporte_prioritario") };
}
