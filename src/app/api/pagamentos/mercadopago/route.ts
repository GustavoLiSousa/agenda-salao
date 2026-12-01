import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { handleNotification, isPaymentsReady, serverDb } from "@/lib/payments/server";
import { reportError } from "@/lib/report-error";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Confere a assinatura x-signature (quando o segredo do webhook está configurado). */
function signatureOk(request: NextRequest, dataId: string) {
  const secret = process.env.MP_WEBHOOK_SECRET;
  const header = request.headers.get("x-signature");
  if (!secret || !header) return true; // sem segredo: seguro mesmo assim, pois o app sempre busca o pagamento no MP
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=") as [string, string]));
  if (!parts.ts || !parts.v1) return false;
  const manifest = `id:${dataId.toLowerCase()};request-id:${request.headers.get("x-request-id") ?? ""};ts:${parts.ts};`;
  const good = createHmac("sha256", secret).update(manifest).digest("hex");
  const a = Buffer.from(good);
  const b = Buffer.from(parts.v1);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Aviso de pagamento do Mercado Pago. O conteúdo do aviso não é confiável:
 * o app só usa o id e busca o pagamento/assinatura direto no Mercado Pago,
 * com o token do salão. Responde 200 para o MP não ficar reenviando.
 */
export async function POST(request: NextRequest) {
  if (!isPaymentsReady()) return NextResponse.json({ ok: true, skipped: true });
  const url = request.nextUrl;
  let body: { type?: string; topic?: string; action?: string; data?: { id?: string | number }; user_id?: string | number } = {};
  try {
    body = await request.json();
  } catch {}
  const type = String(body.type ?? url.searchParams.get("type") ?? url.searchParams.get("topic") ?? "");
  const id = String(body.data?.id ?? url.searchParams.get("data.id") ?? url.searchParams.get("id") ?? "");
  if (!type || !id || !/^[\w-]+$/.test(id)) return NextResponse.json({ ok: true, ignored: true });
  if (!signatureOk(request, id)) return NextResponse.json({ ok: false }, { status: 401 });

  const salon = url.searchParams.get("salon");
  try {
    await handleNotification(serverDb(), {
      type,
      id,
      salonId: salon && UUID.test(salon) ? salon : null,
      mpUserId: body.user_id ? String(body.user_id) : null,
    });
  } catch (e) {
    await reportError({
      source: "servidor",
      message: `Aviso Mercado Pago (${type} ${id}): ${(e as Error).message}`,
      path: "/api/pagamentos/mercadopago",
    });
  }
  return NextResponse.json({ ok: true });
}
