import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseEnv } from "@/lib/supabase/env";
import { deliverPushes } from "@/lib/push";
import { platformConnection, sendWhatsApp } from "@/lib/whatsapp";

type AlertRow = { id: number; kind: string; title: string; body: string; url: string; created_at: string };

const siteUrl = () =>
  (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "") ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** E-mail para o administrador (Resend), com o motivo quando não sai. */
export async function sendAdminEmailDetailed(
  subject: string,
  html: string,
  attachment?: { filename: string; content: string },
): Promise<{ ok: boolean; detail: string }> {
  const key = (process.env.RESEND_API_KEY ?? "").trim();
  const to = (process.env.ADMIN_ALERT_EMAIL ?? "").trim();
  if (!key) return { ok: false, detail: "Falta a variável RESEND_API_KEY na Vercel." };
  if (!to) return { ok: false, detail: "Falta a variável ADMIN_ALERT_EMAIL na Vercel." };
  const from = (process.env.ALERT_FROM_EMAIL ?? "").trim() || "Agenda Inteligente <onboarding@resend.dev>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: to.split(",").map((x) => x.trim()).filter(Boolean),
        subject,
        html,
        ...(attachment
          ? { attachments: [{ filename: attachment.filename, content: Buffer.from(attachment.content).toString("base64") }] }
          : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return { ok: true, detail: `Enviado para ${to}.` };
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    return { ok: false, detail: `O Resend recusou (${res.status}): ${body?.message ?? "sem detalhe"}`.slice(0, 400) };
  } catch (e) {
    return { ok: false, detail: `Sem resposta do Resend: ${(e as Error).message}`.slice(0, 300) };
  }
}

/** E-mail para o administrador (Resend). Sem RESEND_API_KEY ou ADMIN_ALERT_EMAIL, não faz nada. */
export async function sendAdminEmail(subject: string, html: string, attachment?: { filename: string; content: string }) {
  return (await sendAdminEmailDetailed(subject, html, attachment)).ok;
}

/** Teste do botão no painel: um e-mail e um WhatsApp de teste, com o resultado de cada um. */
export async function testAdminChannels() {
  const email = await sendAdminEmailDetailed(
    "Agenda Inteligente · teste de alerta",
    `<p>Este é um teste. Se chegou, os alertas e o relatório diário por e-mail estão funcionando.</p><p><a href="${siteUrl()}/admin">Abrir o painel</a></p>`,
  );
  const phone = (process.env.ADMIN_ALERT_WHATSAPP ?? "").replace(/\D/g, "");
  const conn = platformConnection();
  let whatsapp: { ok: boolean; detail: string };
  if (!phone) whatsapp = { ok: false, detail: "Falta a variável ADMIN_ALERT_WHATSAPP na Vercel." };
  else if (!conn)
    whatsapp = {
      ok: false,
      detail: "O WhatsApp da plataforma ainda não está ligado (faltam as chaves da Meta ou da Z-API na Vercel). Os alertas chegam por e-mail e no celular.",
    };
  else {
    const r = await sendWhatsApp(conn, phone, "Agenda Inteligente · teste de alerta. Se chegou, o alerta pelo WhatsApp está funcionando.", "lembrete");
    whatsapp = r.ok ? { ok: true, detail: "Enviado." } : { ok: false, detail: r.error ?? "O provedor recusou." };
  }
  return { email, whatsapp };
}

export { escapeHtml, siteUrl };

async function sendEmail(rows: AlertRow[]) {
  const base = siteUrl();
  const subject = rows.length === 1 ? rows[0].title : `${rows.length} alertas novos na Agenda Inteligente`;
  const html = rows
    .map(
      (r) =>
        `<p><b>${escapeHtml(r.title)}</b><br>${escapeHtml(r.body)}<br><a href="${base}${r.url}">Abrir no painel do administrador</a></p>`,
    )
    .join("<hr>");
  await sendAdminEmail(subject, html);
}

async function sendAdminWhatsApp(rows: AlertRow[]) {
  const phone = (process.env.ADMIN_ALERT_WHATSAPP ?? "").replace(/\D/g, "");
  const conn = platformConnection();
  if (!phone || !conn) return;
  const base = siteUrl();
  const text = rows.map((r) => `${r.title}\n${r.body}\n${base}${r.url}`).join("\n\n");
  await sendWhatsApp(conn, phone, `Agenda Inteligente · alerta\n\n${text}`.slice(0, 1500), "lembrete");
}

/**
 * Manda ao administrador, na hora, os alertas de falha nova e de chamado ou
 * sugestão novos: push no celular, e-mail (Resend) e WhatsApp, conforme as
 * variáveis configuradas na Vercel. Nunca quebra quem chamou.
 */
export async function deliverAdminAlerts() {
  const secret = (process.env.PUSH_SERVER_SECRET ?? "").trim();
  const { url, key } = supabaseEnv();
  await deliverPushes();
  if (!secret || !url || !key) return;
  try {
    const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await supabase.rpc("server_admin_alerts", { p_secret: secret });
    if (error || !data?.length) return;
    const rows = data as AlertRow[];
    await Promise.allSettled([sendEmail(rows), sendAdminWhatsApp(rows)]);
  } catch {
    // alerta é extra: se o e-mail ou o WhatsApp falhar, a falha continua na tela "Falhas"
  }
}
