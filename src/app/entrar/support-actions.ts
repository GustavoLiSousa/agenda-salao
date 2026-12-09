"use server";

import { cookies, headers } from "next/headers";
import { escapeHtml, sendAdminEmailDetailed, siteUrl } from "@/lib/admin-alert";
import { cleanPhone } from "@/lib/phone";

// Os valores voltam junto com o erro para o formulário não apagar o que foi digitado.
export type AccessHelpState = { ok?: boolean; error?: string; values?: { email: string; phone: string; message: string } };

// Limite simples contra abuso: um pedido a cada 2 minutos por aparelho e por IP.
const COOLDOWN_MS = 2 * 60_000;
const recentByIp = new Map<string, number>();

/**
 * "Problemas com meu acesso" na tela de login: quem não consegue entrar
 * manda um recado, que chega no e-mail de alertas do administrador
 * (ADMIN_ALERT_EMAIL, o mesmo dos alertas de falha).
 */
export async function sendAccessHelp(_: AccessHelpState, formData: FormData): Promise<AccessHelpState> {
  // campo escondido: robôs preenchem, pessoas não
  if (String(formData.get("website") ?? "")) return { ok: true };

  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  const phone = cleanPhone(formData.get("phone")).slice(0, 15);
  const message = String(formData.get("message") ?? "").trim().slice(0, 1500);
  const values = { email, phone: String(formData.get("phone") ?? "").slice(0, 30), message };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Digite o e-mail da sua conta.", values };
  if (message.length < 5) return { error: "Conte em poucas palavras o que está acontecendo.", values };

  const jar = await cookies();
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?";
  const now = Date.now();
  const last = Math.max(Number(jar.get("ai_help_sent")?.value ?? 0) || 0, recentByIp.get(ip) ?? 0);
  if (now - last < COOLDOWN_MS) return { error: "Recebemos seu pedido há pouco. Aguarde uns minutos antes de mandar outro.", values };

  const html = `
    <p><b>Pedido de ajuda com o acesso</b> (tela de login)</p>
    <p><b>E-mail informado:</b> ${escapeHtml(email)}<br>
    <b>WhatsApp:</b> ${phone ? escapeHtml(phone) : "não informado"}</p>
    <p><b>Mensagem:</b><br>${escapeHtml(message).replace(/\n/g, "<br>")}</p>
    <p style="color:#888">Enviado em ${new Date(now).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}.
    <a href="${siteUrl()}/admin">Abrir o painel do administrador</a></p>`;
  const sent = await sendAdminEmailDetailed(`Agenda Inteligente · ajuda com acesso: ${email}`, html);
  if (!sent.ok) {
    console.error("[ajuda-acesso]", sent.detail);
    return { error: "Não conseguimos enviar agora. Tente de novo em alguns minutos.", values };
  }

  recentByIp.set(ip, now);
  if (recentByIp.size > 500) recentByIp.clear();
  jar.set("ai_help_sent", String(now), { maxAge: 600, httpOnly: true, sameSite: "lax", secure: true, path: "/" });
  return { ok: true };
}
