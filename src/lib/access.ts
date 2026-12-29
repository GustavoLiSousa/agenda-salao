import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/**
 * Nível de acesso do salão. Só o administrador muda, na tela do salão no ADM.
 * Nunca muda sozinho por causa do vencimento.
 */
export type AccessLevel = "liberado" | "restrito" | "bloqueado";
export type SalonAccess = { level: AccessLevel; contact: string | null };

/** Nível do salão em uso (painel). Banco sem o SQL: liberado. Uma vez por requisição. */
export const getSalonAccess = cache(async (salonId: string): Promise<SalonAccess> => {
  const supabase = await createClient();
  const { data } = await supabase
    .rpc("salon_access", { p_salon: salonId })
    .maybeSingle<{ level: AccessLevel; contact: string | null }>();
  return { level: data?.level ?? "liberado", contact: data?.contact ?? null };
});

/** O link do salão aceita agendamento novo? (página do cliente) */
export const bookingOpen = cache(async (salonId: string) => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("salon_booking_open", { p_salon: salonId });
  return data !== false;
});
