import "server-only";
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";
import { supabaseEnv } from "@/lib/supabase/env";
import { reportError } from "@/lib/report-error";

/** Chave pública que o navegador usa para ativar os avisos (vazia = avisos no celular desligados). */
export function vapidPublicKey() {
  return (process.env.VAPID_PUBLIC_KEY ?? "").trim();
}

type OutboxRow = {
  notification_id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  title: string;
  body: string;
  url: string;
  kind: string;
};

/**
 * Manda para o celular os avisos que ainda não saíram (novo agendamento,
 * desmarcou, remarcou). Chame com after(deliverPushes) logo depois de mexer
 * em um agendamento. Nunca quebra quem chamou.
 */
export async function deliverPushes() {
  const secret = (process.env.PUSH_SERVER_SECRET ?? "").trim();
  const pub = vapidPublicKey();
  const priv = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
  const { url, key } = supabaseEnv();
  if (!secret || !pub || !priv || !url || !key) return;

  try {
    const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await supabase.rpc("server_push_outbox", { p_secret: secret });
    if (error) {
      // banco ainda sem a parte dos avisos (SQL não rodado): não é falha
      if (error.code === "PGRST202" || error.code === "42883") return;
      throw new Error(`server_push_outbox: ${error.message}`);
    }
    const rows = (data ?? []) as OutboxRow[];
    if (!rows.length) return;

    webpush.setVapidDetails(process.env.VAPID_SUBJECT?.trim() || "mailto:suporte@agendasalao.app", pub, priv);
    const results = await Promise.allSettled(
      rows.map((r) =>
        webpush.sendNotification(
          { endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } },
          JSON.stringify({ title: r.title, body: r.body, url: r.url, tag: `aviso-${r.notification_id}`, kind: r.kind }),
          // cancelamento é urgente: o horário ficou livre agora
          { TTL: 60 * 60, urgency: "high" },
        ),
      ),
    );

    const gone: string[] = [];
    let failed = 0;
    results.forEach((res, i) => {
      if (res.status === "fulfilled") return;
      const code = (res.reason as { statusCode?: number })?.statusCode;
      // 404/410: o aparelho não existe mais (desinstalou, limpou o navegador...)
      if (code === 404 || code === 410) gone.push(rows[i].endpoint);
      else failed++;
    });
    await Promise.all(
      [...new Set(gone)].map((endpoint) => supabase.rpc("server_push_gone", { p_secret: secret, p_endpoint: endpoint })),
    );
    if (failed) {
      const first = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
      await reportError({
        source: "servidor",
        message: `Aviso no celular não saiu (${failed} de ${rows.length})`,
        path: "push",
        details: { erro: String((first?.reason as Error)?.message ?? first?.reason ?? "").slice(0, 300) },
      });
    }
  } catch (e) {
    await reportError({ source: "servidor", message: `Avisos no celular: ${(e as Error).message}`, path: "push" });
  }
}
