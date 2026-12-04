import { deliverAdminAlerts } from "@/lib/admin-alert";

/** O navegador chama depois de registrar uma falha: manda os alertas pendentes ao administrador. */
export async function POST() {
  await deliverAdminAlerts();
  return new Response(null, { status: 204 });
}
