import { runAutomations } from "@/lib/automations";

// Chamado a cada 5 minutos pelo relógio do banco (pg_cron). Só envia o que já
// está na fila e roda as automações no máximo uma vez por minuto, então pode
// ficar público sem risco.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  const result = await runAutomations();
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
