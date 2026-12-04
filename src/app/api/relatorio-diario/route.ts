import { sendDailyReport } from "@/lib/daily-report";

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
  const result = await sendDailyReport();
  return Response.json(result, { status: result.ok ? 200 : 500, headers: { "Cache-Control": "no-store" } });
}
