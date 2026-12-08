import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseEnv } from "@/lib/supabase/env";
import { reportError } from "@/lib/report-error";
import { deliverPushes } from "@/lib/push";
import { platformConnection, sendWhatsApp, type WhatsAppConnection } from "@/lib/whatsapp";

/** Endereço público do app, usado nos links das mensagens. */
export function appOrigin() {
  const explicit = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (explicit) return explicit;
  const prod = (process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "").trim();
  if (prod) return `https://${prod}`;
  const preview = (process.env.VERCEL_URL ?? "").trim();
  return preview ? `https://${preview}` : "";
}

function serverClient() {
  const { url, key } = supabaseEnv();
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function secret() {
  return (process.env.PUSH_SERVER_SECRET ?? "").trim();
}

const missingFn = (code?: string) => code === "PGRST202" || code === "42883";

type OutboxRow = {
  id: number;
  salon_id: string;
  salon_name: string;
  phone: string;
  body: string;
  link_path: string | null;
  kind: string;
  provider: "zapi" | "meta" | "qrcode" | null;
  config: Record<string, string> | null;
};

/** Envia as mensagens de WhatsApp que estão na fila. Nunca quebra quem chamou. */
export async function deliverWhatsApp() {
  const s = secret();
  const supabase = serverClient();
  if (!s || !supabase) return;
  try {
    const { data, error } = await supabase.rpc("server_whatsapp_outbox", { p_secret: s });
    if (error) {
      if (missingFn(error.code)) return; // SQL das automações ainda não rodado
      throw new Error(`server_whatsapp_outbox: ${error.message}`);
    }
    const rows = (data ?? []) as OutboxRow[];
    if (!rows.length) return;
    const origin = appOrigin();
    const fallback = platformConnection();

    let failed = 0;
    let firstError = "";
    const handle = async (r: OutboxRow) => {
        const own = r.provider && r.config ? ({ provider: r.provider, config: r.config } as unknown as WhatsAppConnection) : null;
        const conn = own ?? fallback;
        if (!conn) {
          await supabase.rpc("server_whatsapp_result", {
            p_secret: s,
            p_id: r.id,
            p_status: "skipped",
            p_error: "WhatsApp do salão não conectado",
          });
          return;
        }
        const link = r.link_path && origin ? `${origin}${r.link_path}` : "";
        let text = r.body.replace("{{link}}", link).trim();
        // número da plataforma: deixa claro de qual salão é a mensagem
        if (!own) text = `*${r.salon_name}*\n${text}`;
        const res = await sendWhatsApp(conn, r.phone, text, r.kind);
        if (!res.ok) {
          failed++;
          firstError ||= res.error;
        }
        await supabase.rpc("server_whatsapp_result", {
          p_secret: s,
          p_id: r.id,
          p_status: res.ok ? "sent" : res.retry ? "failed" : "skipped",
          p_error: res.ok ? null : res.error,
          p_provider_id: res.ok ? (res.id ?? null) : null,
        });
    };
    // WhatsApp por QR code: uma mensagem de cada vez por salão (parece gente,
    // não robô, e protege o número); os outros provedores vão juntos.
    const bySalon = new Map<string, OutboxRow[]>();
    for (const r of rows) {
      if (r.provider !== "qrcode") continue;
      bySalon.set(r.salon_id, [...(bySalon.get(r.salon_id) ?? []), r]);
    }
    await Promise.all([
      ...rows.filter((r) => r.provider !== "qrcode").map(handle),
      ...[...bySalon.values()].map(async (list) => {
        for (const r of list) await handle(r);
      }),
    ]);
    if (failed) {
      await reportError({
        source: "servidor",
        message: `WhatsApp automático não saiu (${failed} de ${rows.length})`,
        path: "whatsapp",
        details: { erro: firstError },
      });
    }
  } catch (e) {
    await reportError({ source: "servidor", message: `WhatsApp automático: ${(e as Error).message}`, path: "whatsapp" });
  }
}

/** Manda o que estiver na fila: notificações no celular e WhatsApp. */
export async function deliverAll() {
  await Promise.all([deliverPushes(), deliverWhatsApp()]);
}

/**
 * Roda as automações (lembretes, pesquisa, retorno, abandonados) e envia.
 * Chamado pelo relógio do banco a cada 5 minutos e pela tela Automações.
 */
export async function runAutomations() {
  const s = secret();
  const supabase = serverClient();
  if (!s || !supabase) return { ok: false, reason: "PUSH_SERVER_SECRET ausente" };
  const origin = appOrigin();
  const { error } = await supabase.rpc("server_run_automations", {
    p_secret: s,
    p_app_url: origin.startsWith("https://") ? origin : null,
  });
  if (error && !missingFn(error.code)) {
    await reportError({ source: "servidor", message: `Automações: ${error.message}`, path: "automacoes" });
  }
  await deliverAll();
  return { ok: !error };
}
