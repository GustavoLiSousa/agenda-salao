import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { evolutionEnv } from "@/lib/evolution";
import { serverSecret } from "@/lib/guest";
import { platformConnection } from "@/lib/whatsapp";

/**
 * O salão já consegue mandar WhatsApp automático? Quem agenda sem conta só é
 * avisado da vaga por WhatsApp, então a lista de espera só aparece para essa
 * pessoa quando a resposta é sim. Em dúvida (SQL não rodado), responde não.
 */
export async function salonSendsWhatsApp(supabase: SupabaseClient, salonId: string) {
  if (platformConnection()) return true;
  const secret = serverSecret();
  if (!secret) return false;
  const { data, error } = await supabase.rpc("server_salon_whatsapp_ready", { p_secret: secret, p_salon: salonId });
  if (error || !data) return false;
  return data !== "qrcode" || evolutionEnv() !== null;
}
