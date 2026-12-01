import { NextResponse, type NextRequest } from "next/server";
import { exchangeCode } from "@/lib/payments/mercadopago";
import { connectSalon, paymentErrorMessage, serverDb, verifyState } from "@/lib/payments/server";
import { requireOwner } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Volta da autorização do Mercado Pago: guarda os tokens do salão. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const back = (q: string) => NextResponse.redirect(new URL(`/painel/pagamentos?${q}`, url.origin));
  const code = url.searchParams.get("code");
  const salonId = verifyState(url.searchParams.get("state") ?? "");
  if (!code || !salonId) return back("erro=" + encodeURIComponent("Autorização não concluída. Tente conectar de novo."));

  const { membership } = await requireOwner();
  if (membership.salon.id !== salonId) return back("erro=" + encodeURIComponent("Entre no salão certo e conecte de novo."));
  try {
    const tokens = await exchangeCode(code, `${url.origin}/api/pagamentos/mercadopago/conectar`);
    await connectSalon(serverDb(), salonId, tokens);
  } catch (e) {
    return back("erro=" + encodeURIComponent(paymentErrorMessage(e)));
  }
  return back("ok=conta");
}
