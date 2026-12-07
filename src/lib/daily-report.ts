import "server-only";
import { createClient } from "@supabase/supabase-js";
import { escapeHtml, sendAdminEmailDetailed, siteUrl } from "@/lib/admin-alert";
import { buildFixReport, type FixReportData } from "@/lib/fix-report";
import { supabaseEnv } from "@/lib/supabase/env";

/**
 * Monta e manda por e-mail o relatório para correção. Usado pelo agendador
 * das 7h e pelo botão "Mandar o relatório agora" no painel do administrador.
 */
export async function sendDailyReport() {
  const secret = (process.env.PUSH_SERVER_SECRET ?? "").trim();
  const { url, key } = supabaseEnv();
  if (!secret || !url || !key) return { ok: false as const, motivo: "configuração incompleta (PUSH_SERVER_SECRET ou Supabase)" };

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("server_fix_report", { p_secret: secret });
  if (error) return { ok: false as const, motivo: error.message };

  const report = buildFixReport(data as FixReportData);
  const total = report.errors + report.problems + report.ideas;
  const day = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date());
  const subject = total
    ? `Agenda Inteligente · ${day}: ${report.errors} falha(s), ${report.problems} problema(s), ${report.ideas} sugestão(ões)`
    : `Agenda Inteligente · ${day}: tudo certo, nenhuma falha aberta`;
  const html = `<p>${
    total
      ? "Segue o relatório do dia. Copie o texto abaixo (ou o arquivo anexo) e cole na conversa com o Claude para pedir as correções."
      : "Nenhuma falha aberta, nenhum problema relatado e nenhuma sugestão pendente. 🎉"
  }</p><p><a href="${siteUrl()}/admin/suporte?tipo=texto">Abrir o texto para correção no painel</a></p>${
    total ? `<pre style="white-space:pre-wrap;font-size:12px">${escapeHtml(report.text)}</pre>` : ""
  }`;
  const sent = await sendAdminEmailDetailed(
    subject,
    html,
    total ? { filename: `relatorio-correcao-${new Date().toISOString().slice(0, 10)}.md`, content: report.text } : undefined,
  );
  return { ok: sent.ok, motivo: sent.detail, errors: report.errors, problems: report.problems, ideas: report.ideas };
}
