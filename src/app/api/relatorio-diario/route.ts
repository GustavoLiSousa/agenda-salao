import { createClient } from "@supabase/supabase-js";
import { escapeHtml, sendAdminEmail, siteUrl } from "@/lib/admin-alert";
import { buildFixReport, type FixReportData } from "@/lib/fix-report";
import { supabaseEnv } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Relatório diário para correção, chamado todo dia às 7h (horário de Brasília)
 * pelo agendador da Vercel (vercel.json). Vai para o e-mail do administrador
 * mesmo quando não houve problema, para você saber que está tudo certo.
 */
export async function GET(request: Request) {
  const cron = (process.env.CRON_SECRET ?? "").trim();
  if (cron && request.headers.get("authorization") !== `Bearer ${cron}`) {
    return new Response("forbidden", { status: 403 });
  }
  const secret = (process.env.PUSH_SERVER_SECRET ?? "").trim();
  const { url, key } = supabaseEnv();
  if (!secret || !url || !key) return Response.json({ ok: false, motivo: "configuração incompleta" });

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("server_fix_report", { p_secret: secret });
  if (error) return Response.json({ ok: false, motivo: error.message }, { status: 500 });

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
  }</p><p><a href="${siteUrl()}/admin/relatorio">Abrir o relatório no painel</a></p>${
    total ? `<pre style="white-space:pre-wrap;font-size:12px">${escapeHtml(report.text)}</pre>` : ""
  }`;
  const sent = await sendAdminEmail(
    subject,
    html,
    total ? { filename: `relatorio-correcao-${new Date().toISOString().slice(0, 10)}.md`, content: report.text } : undefined,
  );
  return Response.json({ ok: true, enviado: sent, ...report, text: undefined }, { headers: { "Cache-Control": "no-store" } });
}
