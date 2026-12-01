import { randomUUID } from "node:crypto";

/**
 * Cliente da API do Mercado Pago (https://www.mercadopago.com.br/developers).
 *
 * Variáveis de ambiente (nunca no código):
 * - MP_CLIENT_ID / MP_CLIENT_SECRET  aplicação da PLATAFORMA (Suas integrações › Credenciais de produção).
 *                                    Cada salão autoriza esta aplicação na conta dele (OAuth).
 * - MP_WEBHOOK_SECRET                assinatura secreta dos avisos (Suas integrações › Webhooks). Opcional,
 *                                    mas recomendado: confere que o aviso veio mesmo do Mercado Pago.
 */

const API = "https://api.mercadopago.com";

export class MpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function isMpConfigured() {
  return Boolean(process.env.MP_CLIENT_ID && process.env.MP_CLIENT_SECRET);
}

type Json = Record<string, unknown>;

export async function mp<T = Json>(
  token: string,
  path: string,
  init: { method?: string; body?: unknown; idempotent?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  if (init.idempotent) headers["X-Idempotency-Key"] = randomUUID();
  const res = await fetch(API + path, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers,
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const d = data as { message?: string; cause?: { description?: string }[] } | null;
    const msg = d?.cause?.map((c) => c.description).filter(Boolean).join(" ") || d?.message || `Mercado Pago respondeu ${res.status}`;
    throw new MpError(msg, res.status);
  }
  return data as T;
}

// ---------------------------------------------------------------------
// Conectar a conta do salão (OAuth)
// ---------------------------------------------------------------------

export function authorizeUrl(state: string, redirectUri: string) {
  const u = new URL("https://auth.mercadopago.com.br/authorization");
  u.searchParams.set("client_id", process.env.MP_CLIENT_ID ?? "");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("platform_id", "mp");
  u.searchParams.set("state", state);
  u.searchParams.set("redirect_uri", redirectUri);
  return u.toString();
}

export type MpTokens = {
  access_token: string;
  refresh_token: string;
  public_key?: string;
  user_id: number | string;
  expires_in: number;
  live_mode?: boolean;
};

async function oauth(body: Json) {
  const res = await fetch(`${API}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: process.env.MP_CLIENT_ID, client_secret: process.env.MP_CLIENT_SECRET, ...body }),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => null)) as (MpTokens & { message?: string }) | null;
  if (!res.ok || !data?.access_token) throw new MpError(data?.message ?? `Autorização recusada (${res.status})`, res.status);
  return data;
}

export const exchangeCode = (code: string, redirectUri: string) =>
  oauth({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
export const refreshTokens = (refreshToken: string) => oauth({ grant_type: "refresh_token", refresh_token: refreshToken });

export async function me(token: string) {
  return mp<{ id: number; nickname?: string; email?: string; first_name?: string; last_name?: string }>(token, "/users/me");
}

// ---------------------------------------------------------------------
// Pagamentos
// ---------------------------------------------------------------------

export type MpPayment = {
  id: number;
  status: string; // pending, approved, authorized, in_process, rejected, cancelled, refunded, charged_back
  transaction_amount: number;
  payment_method_id?: string;
  payment_type_id?: string;
  external_reference?: string | null;
  date_approved?: string | null;
  date_created?: string;
  transaction_details?: { net_received_amount?: number };
  point_of_interaction?: { transaction_data?: { qr_code?: string; qr_code_base64?: string; ticket_url?: string } };
  date_of_expiration?: string | null;
};

/** PIX com QR Code. application_fee = parte da plataforma, separada pelo próprio Mercado Pago. */
export async function createPix(
  token: string,
  p: {
    amount: number;
    description: string;
    email: string;
    firstName?: string;
    externalReference: string;
    notificationUrl: string;
    applicationFee?: number;
    expiresAt: Date;
  },
) {
  return mp<MpPayment>(token, "/v1/payments", {
    idempotent: true,
    body: {
      transaction_amount: p.amount,
      description: p.description,
      payment_method_id: "pix",
      payer: { email: p.email, first_name: p.firstName },
      external_reference: p.externalReference,
      notification_url: p.notificationUrl,
      application_fee: p.applicationFee || undefined,
      date_of_expiration: p.expiresAt.toISOString().replace("Z", "+00:00"),
    },
  });
}

/** Cartão: página segura do Mercado Pago (Checkout Pro). marketplace_fee = parte da plataforma. */
export async function createCardCheckout(
  token: string,
  p: {
    amount: number;
    title: string;
    email?: string;
    externalReference: string;
    notificationUrl: string;
    marketplaceFee?: number;
    backUrl: string;
  },
) {
  return mp<{ id: string; init_point: string; sandbox_init_point?: string }>(token, "/checkout/preferences", {
    body: {
      items: [{ title: p.title, quantity: 1, unit_price: p.amount, currency_id: "BRL" }],
      payer: p.email ? { email: p.email } : undefined,
      external_reference: p.externalReference,
      notification_url: p.notificationUrl,
      marketplace_fee: p.marketplaceFee || undefined,
      back_urls: { success: p.backUrl, pending: p.backUrl, failure: p.backUrl },
      auto_return: "approved",
      payment_methods: { excluded_payment_types: [{ id: "ticket" }, { id: "atm" }], installments: 1 },
    },
  });
}

export async function getPayment(token: string, id: string | number) {
  return mp<MpPayment>(token, `/v1/payments/${id}`);
}

/** Procura pagamentos de um carrinho (pago pela página do cartão). */
export async function searchByReference(token: string, ref: string) {
  const r = await mp<{ results: MpPayment[] }>(
    token,
    `/v1/payments/search?external_reference=${encodeURIComponent(ref)}&sort=date_created&criteria=desc`,
  );
  return r.results ?? [];
}

export async function cancelPayment(token: string, id: string | number) {
  return mp(token, `/v1/payments/${id}`, { method: "PUT", body: { status: "cancelled" } });
}

export async function refundPayment(token: string, id: string | number) {
  return mp(token, `/v1/payments/${id}/refunds`, { body: {}, idempotent: true });
}

// ---------------------------------------------------------------------
// Assinaturas (clube)
// ---------------------------------------------------------------------

export type MpPreapproval = { id: string; status: string; init_point?: string; external_reference?: string | null };

/** Assinatura mensal no cartão. O cliente cadastra o cartão na página do Mercado Pago. */
export async function createPreapproval(
  token: string,
  s: { reason: string; email: string; amount: number; externalReference: string; backUrl: string },
) {
  return mp<MpPreapproval>(token, "/preapproval", {
    body: {
      reason: s.reason,
      external_reference: s.externalReference,
      payer_email: s.email,
      back_url: s.backUrl,
      status: "pending",
      auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: s.amount, currency_id: "BRL" },
    },
  });
}

export async function getPreapproval(token: string, id: string) {
  return mp<MpPreapproval>(token, `/preapproval/${id}`);
}

export async function cancelPreapproval(token: string, id: string) {
  return mp(token, `/preapproval/${id}`, { method: "PUT", body: { status: "cancelled" } });
}

export type MpAuthorizedPayment = {
  id: number;
  preapproval_id: string;
  status: string; // scheduled, processed, recycling, cancelled
  transaction_amount: number;
  debit_date?: string;
  external_reference?: string | null;
  payment?: { id?: number; status?: string };
};

export async function getAuthorizedPayment(token: string, id: string) {
  return mp<MpAuthorizedPayment>(token, `/authorized_payments/${id}`);
}

export const toReais = (cents: number) => Math.round(cents) / 100;
export const toCents = (reais: number | undefined | null) =>
  reais === undefined || reais === null ? null : Math.round(Number(reais) * 100);
