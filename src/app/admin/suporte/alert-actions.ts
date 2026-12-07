"use server";

import { testAdminChannels } from "@/lib/admin-alert";
import { sendDailyReport } from "@/lib/daily-report";
import { requireAdmin } from "@/lib/session";

export type AlertTestState = { lines?: { ok: boolean; label: string; detail: string }[] };

/** Botão "Testar alertas": manda um e-mail e um WhatsApp de teste e o relatório do dia. */
export async function testAlerts(): Promise<AlertTestState> {
  await requireAdmin();
  const [channels, report] = await Promise.all([testAdminChannels(), sendDailyReport()]);
  return {
    lines: [
      { ok: channels.email.ok, label: "E-mail de alerta", detail: channels.email.detail },
      { ok: report.ok, label: "Relatório do dia por e-mail", detail: report.motivo },
      { ok: channels.whatsapp.ok, label: "WhatsApp de alerta", detail: channels.whatsapp.detail },
    ],
  };
}
