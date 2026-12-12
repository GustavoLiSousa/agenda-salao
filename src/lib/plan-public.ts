import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * O plano do salão libera o recurso? Serve para as páginas do cliente (com
 * ou sem conta). Se o banco ainda não tem a função, libera, como antes.
 */
export async function salonHasFeature(supabase: SupabaseClient, salonId: string, key: string) {
  const { data, error } = await supabase.rpc("salon_has_feature", { p_salon: salonId, p_feature: key });
  if (error) return true;
  return data !== false;
}
