import { createClient } from "@supabase/supabase-js";
import { supabaseEnv } from "@/lib/supabase/env";

type Report = { source: "servidor" | "navegador"; message: string; path?: string | null; digest?: string | null; details?: Record<string, unknown> };

/** Avisa uma falha para a tela "Falhas" do administrador. Nunca quebra quem chamou. */
export async function reportError(r: Report, token?: string) {
  try {
    const { url, key } = supabaseEnv();
    if (!url || !key) return;
    const supabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
    });
    await supabase.rpc("log_app_error", {
      p_source: r.source,
      p_message: String(r.message ?? "").slice(0, 500),
      p_path: r.path ? String(r.path).slice(0, 300) : null,
      p_digest: r.digest ?? null,
      p_details: r.details ?? {},
    });
  } catch {
    // sem internet ou banco fora: não há o que fazer aqui
  }
}
