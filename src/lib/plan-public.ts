import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/**
 * Recursos que o plano do salão libera (plano + extras marcados pelo ADM),
 * para as páginas do cliente, com ou sem conta. Devolve uma função
 * "tem o recurso?". Sem plano escolhido, ou banco sem a função, libera tudo.
 */
export const salonFeatures = cache(async (salonId: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("salon_features", { p_salon: salonId });
  const list = error || data == null ? null : (data as string[]);
  return (key: string) => list === null || list.includes(key);
});

/** Atalho: o salão tem este recurso? */
export async function salonHasFeature(_supabase: unknown, salonId: string, key: string) {
  return (await salonFeatures(salonId))(key);
}
