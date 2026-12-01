import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient as createPlainClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseEnv } from "@/lib/supabase/env";
import { reportError } from "@/lib/report-error";
import {
  MpError,
  cancelPayment,
  cancelPreapproval,
  createCardCheckout,
  createPix,
  createPreapproval,
  getAuthorizedPayment,
  getPayment,
  getPreapproval,
  isMpConfigured,
  me,
  refreshTokens,
  refundPayment,
  searchByReference,
  toCents,
  toReais,
  type MpPayment,
  type MpTokens,
} from "./mercadopago";

/**
 * Operações de pagamento feitas pelo servidor do app (Mercado Pago).
 * O banco só aceita as funções server_* com o segredo PAYMENTS_SERVER_SECRET
 * (lá fica apenas o sha256 dele).
 */

export function paymentsSecret() {
  return process.env.PAYMENTS_SERVER_SECRET ?? "";
}

/** Tudo pronto para cobrar? (aplicação do Mercado Pago + segredo do servidor) */
export function isPaymentsReady() {
  return isMpConfigured() && !!paymentsSecret();
}

/** Banco sem login (aviso do Mercado Pago). As funções server_* conferem o segredo. */
export function serverDb(): SupabaseClient {
  const { url, key } = supabaseEnv();
  return createPlainClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export class PaymentUserError extends Error {}

/** Mensagem amigável para mostrar na tela. */
export function paymentErrorMessage(e: unknown) {
  if (e instanceof PaymentUserError) return e.message;
  if (e instanceof MpError) return `O Mercado Pago recusou: ${e.message}`;
  return "Não foi possível falar com o Mercado Pago agora. Tente de novo em instantes.";
}

// ---------------------------------------------------------------------
// Conta do salão
// ---------------------------------------------------------------------

type Gateway = {
  access_token: string | null;
  refresh_token: string | null;
  expires_at: string | null;
  mp_user_id: string | null;
  account_status: string | null;
  take_rate_pct: number;
  salon_name: string;
};

export async function saveTokens(db: SupabaseClient, salonId: string, t: MpTokens, holder: string | null) {
  const { error } = await db.rpc("server_save_mp_tokens", {
    p_secret: paymentsSecret(),
    p_salon: salonId,
    p_mp_user_id: String(t.user_id),
    p_access_token: t.access_token,
    p_refresh_token: t.refresh_token,
    p_public_key: t.public_key ?? null,
    p_expires_at: new Date(Date.now() + (t.expires_in ?? 15_552_000) * 1000).toISOString(),
    p_holder_name: holder,
    p_live_mode: !!t.live_mode,
  });
  if (error) throw new Error(error.message);
}

/** Token do salão, renovado sozinho quando faltam menos de 15 dias para vencer. */
export async function salonGateway(db: SupabaseClient, salonId: string) {
  const { data, error } = await db
    .rpc("server_salon_gateway", { p_secret: paymentsSecret(), p_salon: salonId })
    .maybeSingle<Gateway>();
  if (error) throw new Error(error.message);
  if (!data?.access_token) return data ? { ...data, token: null } : null;
  let token = data.access_token;
  const soon = data.expires_at && new Date(data.expires_at).getTime() - Date.now() < 15 * 86_400_000;
  if (soon && data.refresh_token) {
    try {
      const t = await refreshTokens(data.refresh_token);
      await saveTokens(db, salonId, t, null);
      token = t.access_token;
    } catch (e) {
      await db.rpc("server_set_account_status", {
        p_secret: paymentsSecret(),
        p_salon: salonId,
        p_status: "error",
        p_detail: "A autorização do Mercado Pago venceu. Conecte a conta de novo.",
      });
      await reportError({ source: "servidor", message: `Renovar token MP: ${(e as Error).message}` });
    }
  }
  return { ...data, token };
}

/** Conta conectada: guarda os tokens e o nome do titular. */
export async function connectSalon(db: SupabaseClient, salonId: string, t: MpTokens) {
  const who = await me(t.access_token).catch(() => null);
  const holder = who ? [who.first_name, who.last_name].filter(Boolean).join(" ") || who.nickname || who.email || null : null;
  await saveTokens(db, salonId, t, holder);
}

// "state" do OAuth: salão + validade, assinado com o segredo do servidor
export function signState(salonId: string) {
  const body = `${salonId}.${Date.now() + 30 * 60_000}`;
  const sig = createHmac("sha256", paymentsSecret()).update(body).digest("hex").slice(0, 32);
  return `${body}.${sig}`;
}
export function verifyState(state: string) {
  const [salonId, exp, sig] = state.split(".");
  if (!salonId || !exp || !sig || Number(exp) < Date.now()) return null;
  const good = createHmac("sha256", paymentsSecret()).update(`${salonId}.${exp}`).digest("hex").slice(0, 32);
  const a = Buffer.from(sig);
  const b = Buffer.from(good);
  return a.length === b.length && timingSafeEqual(a, b) ? salonId : null;
}

// ---------------------------------------------------------------------
// Carrinho
// ---------------------------------------------------------------------

type ServerCheckout = {
  id: string;
  salon_id: string;
  client_id: string | null;
  kind: "deposit" | "package" | "club";
  status: string;
  description: string;
  amount_cents: number;
  membership_id: string | null;
  gateway_payment_id: string | null;
  gateway_subscription_id: string | null;
  client_name: string | null;
  client_phone: string | null;
  client_email: string | null;
  hold_expires_at: string | null;
  appointment_status: string | null;
  salon_timezone: string;
  salon_slug: string;
};

async function loadCheckout(db: SupabaseClient, id: string) {
  const { data, error } = await db
    .rpc("server_checkout", { p_secret: paymentsSecret(), p_id: id })
    .maybeSingle<ServerCheckout>();
  if (error) throw new Error(error.message);
  return data;
}

async function saveCharge(
  db: SupabaseClient,
  id: string,
  billingType: string,
  paymentId: string | null,
  subscriptionId: string | null,
  url: string | null,
  pix?: { payload: string; image: string; expires: string | null },
) {
  const { error } = await db.rpc("server_checkout_charge", {
    p_secret: paymentsSecret(),
    p_id: id,
    p_billing_type: billingType,
    p_payment_id: paymentId,
    p_subscription_id: subscriptionId,
    p_invoice_url: url,
    p_pix_payload: pix?.payload ?? null,
    p_pix_qr_image: pix?.image ?? null,
    p_pix_expires_at: pix?.expires ?? null,
  });
  if (error) throw new Error(error.message);
}

const feeOf = (cents: number, pct: number) => Math.round((cents * Number(pct || 0)) / 100) / 100;

/**
 * Cria a cobrança de um carrinho no Mercado Pago, na conta do salão.
 * - sinal e pacote: PIX (QR Code na tela) ou cartão (página segura do MP)
 * - clube: assinatura mensal no cartão (página do MP)
 * A parte da plataforma sai sozinha no PIX e no cartão avulso.
 */
export async function chargeCheckout(
  db: SupabaseClient,
  checkoutId: string,
  opts: { method: "PIX" | "CREDIT_CARD"; email: string; baseUrl: string },
): Promise<{ redirect?: string }> {
  if (!isPaymentsReady()) throw new PaymentUserError("Pagamentos pelo app ainda não estão ligados.");
  const c = await loadCheckout(db, checkoutId);
  if (!c) throw new PaymentUserError("Pagamento não encontrado.");
  if (!["open", "awaiting_payment"].includes(c.status)) throw new PaymentUserError("Este pagamento já foi encerrado.");
  const hold = c.hold_expires_at ? new Date(c.hold_expires_at) : null;
  if (c.kind === "deposit") {
    if (c.appointment_status !== "confirmed") throw new PaymentUserError("Este horário não está mais reservado.");
    if (hold && hold.getTime() < Date.now()) throw new PaymentUserError("O tempo para pagar o sinal acabou. Agende de novo.");
  }
  const email = (opts.email || c.client_email || "").trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new PaymentUserError("Informe um e-mail válido para o comprovante.");

  const gw = await salonGateway(db, c.salon_id);
  if (!gw?.token || gw.account_status !== "active") throw new PaymentUserError("O salão ainda não recebe pagamentos pelo app.");
  const token = gw.token;
  const back = `${opts.baseUrl}/${c.salon_slug}/pagar/${c.id}`;
  const notify = `${opts.baseUrl}/api/pagamentos/mercadopago?salon=${c.salon_id}`;
  const title = `${c.description} · ${gw.salon_name}`.slice(0, 200);

  if (c.kind === "club") {
    const sub = await createPreapproval(token, {
      reason: title,
      email,
      amount: toReais(c.amount_cents),
      externalReference: c.id,
      backUrl: back,
    });
    await saveCharge(db, c.id, "CREDIT_CARD", null, sub.id, sub.init_point ?? null);
    return { redirect: sub.init_point };
  }

  // trocou de forma de pagamento: cancela o PIX antigo para não pagar duas vezes
  if (c.gateway_payment_id) await cancelPayment(token, c.gateway_payment_id).catch(() => null);

  const fee = feeOf(c.amount_cents, gw.take_rate_pct);
  if (opts.method === "CREDIT_CARD") {
    const pref = await createCardCheckout(token, {
      amount: toReais(c.amount_cents),
      title,
      email,
      externalReference: c.id,
      notificationUrl: notify,
      marketplaceFee: fee,
      backUrl: back,
    });
    await saveCharge(db, c.id, "CREDIT_CARD", null, null, pref.init_point);
    return { redirect: pref.init_point };
  }

  // PIX vale até o fim da reserva (sinal) ou 24 h (pacote); mínimo de 30 min exigido pelo MP
  const expires = new Date(Math.max(hold?.getTime() ?? Date.now() + 86_400_000, Date.now() + 31 * 60_000));
  const p = await createPix(token, {
    amount: toReais(c.amount_cents),
    description: title,
    email,
    firstName: c.client_name?.split(" ")[0],
    externalReference: c.id,
    notificationUrl: notify,
    applicationFee: fee,
    expiresAt: expires,
  });
  const tx = p.point_of_interaction?.transaction_data;
  if (!tx?.qr_code) throw new PaymentUserError("O Mercado Pago não gerou o PIX. Confira se a conta do salão tem chave PIX.");
  await saveCharge(db, c.id, "PIX", String(p.id), null, tx.ticket_url ?? null, {
    payload: tx.qr_code,
    image: tx.qr_code_base64 ?? "",
    expires: p.date_of_expiration ?? expires.toISOString(),
  });
  return {};
}

// ---------------------------------------------------------------------
// Eventos (aviso do Mercado Pago / conferência)
// ---------------------------------------------------------------------

type EventInput = {
  event: "PAYMENT_RECEIVED" | "PAYMENT_OVERDUE" | "PAYMENT_REFUNDED" | "PAYMENT_UPDATED" | "SUBSCRIPTION_DELETED";
  paymentId: string | null;
  subscriptionId?: string | null;
  externalRef?: string | null;
  status?: string | null;
  valueCents?: number | null;
  netCents?: number | null;
  method?: string | null;
  due?: string | null;
};

export async function applyPaymentEvent(db: SupabaseClient, e: EventInput) {
  const { data, error } = await db
    .rpc("server_payment_event", {
      p_secret: paymentsSecret(),
      p_event: e.event,
      p_payment_id: e.paymentId,
      p_subscription_id: e.subscriptionId ?? null,
      p_external_ref: e.externalRef ?? null,
      p_status: e.status ?? null,
      p_value_cents: e.valueCents ?? null,
      p_net_cents: e.netCents ?? null,
      p_billing_type: e.method ?? null,
      p_due: e.due ? e.due.slice(0, 10) : null,
    })
    .maybeSingle<{ result: string; salon_id: string | null; payment_id: string | null }>();
  if (error) throw new Error(error.message);

  // pagou depois que o horário foi liberado: devolve o dinheiro
  if (data?.result === "late_refund" && data.salon_id && data.payment_id) {
    const gw = await salonGateway(db, data.salon_id);
    if (gw?.token) {
      try {
        await refundPayment(gw.token, data.payment_id);
        await db.rpc("server_mark_gateway_refund", { p_secret: paymentsSecret(), p_payment_id: data.payment_id, p_refunded: true });
      } catch (err) {
        await reportError({ source: "servidor", message: `Estorno automático falhou: ${(err as Error).message}` });
      }
    }
  }
  return data?.result ?? "ignored";
}

function paymentEvent(p: MpPayment, subscriptionId?: string | null): EventInput {
  const event =
    p.status === "approved"
      ? "PAYMENT_RECEIVED"
      : p.status === "refunded" || p.status === "charged_back"
        ? "PAYMENT_REFUNDED"
        : "PAYMENT_UPDATED";
  return {
    event,
    paymentId: String(p.id),
    subscriptionId,
    externalRef: p.external_reference ?? null,
    status: p.status,
    valueCents: toCents(p.transaction_amount),
    netCents: toCents(p.transaction_details?.net_received_amount),
    method: p.payment_method_id === "pix" ? "PIX" : p.payment_type_id === "credit_card" ? "CREDIT_CARD" : p.payment_method_id ?? null,
    due: p.date_approved ?? p.date_created ?? null,
  };
}

/** Aviso do Mercado Pago: busca o recurso na conta do salão e aplica. */
export async function handleNotification(db: SupabaseClient, n: { type: string; id: string; salonId: string | null; mpUserId: string | null }) {
  let salonId = n.salonId;
  if (!salonId && n.mpUserId) {
    const { data } = await db.rpc("server_salon_by_mp_user", { p_secret: paymentsSecret(), p_mp_user: n.mpUserId });
    salonId = (data as string | null) ?? null;
  }
  if (!salonId) return "no_salon";
  const gw = await salonGateway(db, salonId);
  if (!gw?.token) return "no_token";

  if (n.type === "payment") {
    const p = await getPayment(gw.token, n.id);
    return applyPaymentEvent(db, paymentEvent(p));
  }
  if (n.type === "subscription_authorized_payment") {
    const ap = await getAuthorizedPayment(gw.token, n.id);
    const paid = ap.payment?.status === "approved";
    const failed = ap.status === "recycling" || ap.payment?.status === "rejected";
    if (!paid && !failed) return "ignored";
    return applyPaymentEvent(db, {
      event: paid ? "PAYMENT_RECEIVED" : "PAYMENT_OVERDUE",
      paymentId: ap.payment?.id ? String(ap.payment.id) : `ap_${ap.id}`,
      subscriptionId: ap.preapproval_id,
      externalRef: ap.external_reference ?? null,
      status: paid ? "approved" : "rejected",
      valueCents: toCents(ap.transaction_amount),
      method: "CREDIT_CARD",
      due: ap.debit_date ?? null,
    });
  }
  if (n.type === "subscription_preapproval") {
    const s = await getPreapproval(gw.token, n.id);
    if (s.status === "cancelled")
      return applyPaymentEvent(db, { event: "SUBSCRIPTION_DELETED", paymentId: null, subscriptionId: s.id, externalRef: s.external_reference });
    return "ignored";
  }
  return "ignored";
}

/** Confere no Mercado Pago se o carrinho foi pago (tela aberta / botão "Já paguei"). */
export async function syncCheckout(db: SupabaseClient, checkoutId: string) {
  if (!isPaymentsReady()) return null;
  const c = await loadCheckout(db, checkoutId);
  if (!c || c.status !== "awaiting_payment") return c?.status ?? null;
  const gw = await salonGateway(db, c.salon_id);
  if (!gw?.token) return c.status;
  let payments: MpPayment[] = [];
  if (c.gateway_payment_id) payments = [await getPayment(gw.token, c.gateway_payment_id)];
  else payments = await searchByReference(gw.token, c.id).catch(() => []);
  const paid = payments.find((p) => p.status === "approved");
  if (paid) {
    await applyPaymentEvent(db, paymentEvent(paid, c.gateway_subscription_id));
    return "paid";
  }
  return c.status;
}

/** Cliente desmarcou: devolve o sinal se foi dentro do prazo combinado. */
export async function refundDepositIfEligible(db: SupabaseClient, token: string) {
  if (!isPaymentsReady()) return null;
  const secret = paymentsSecret();
  const { data } = await db
    .rpc("server_refund_target", { p_secret: secret, p_token: token })
    .maybeSingle<{ salon_id: string; gateway_payment_id: string; amount_cents: number; eligible: boolean }>();
  if (!data) return null;
  if (!data.eligible) {
    await db.rpc("server_mark_gateway_refund", { p_secret: secret, p_payment_id: data.gateway_payment_id, p_refunded: false });
    return "kept" as const;
  }
  const gw = await salonGateway(db, data.salon_id);
  if (!gw?.token) return null;
  try {
    await refundPayment(gw.token, data.gateway_payment_id);
    await db.rpc("server_mark_gateway_refund", { p_secret: secret, p_payment_id: data.gateway_payment_id, p_refunded: true });
    return "refunded" as const;
  } catch (e) {
    await reportError({ source: "servidor", message: `Devolução do sinal falhou: ${(e as Error).message}` });
    return null;
  }
}

/** Cancela a assinatura do clube no Mercado Pago e no app. */
export async function cancelMembership(db: SupabaseClient, membershipId: string, salonId: string, subscriptionId: string | null) {
  if (subscriptionId) {
    const gw = await salonGateway(db, salonId);
    if (gw?.token) {
      try {
        await cancelPreapproval(gw.token, subscriptionId);
      } catch (e) {
        if (!(e instanceof MpError && e.status === 404)) throw e;
      }
    }
  }
  const { error } = await db.rpc("server_membership_cancelled", { p_secret: paymentsSecret(), p_id: membershipId });
  if (error) throw new Error(error.message);
}

/** Mensalidade em atraso: página do Mercado Pago para trocar o cartão / pagar. */
export async function overdueUrl(db: SupabaseClient, salonId: string, subscriptionId: string) {
  const gw = await salonGateway(db, salonId);
  if (!gw?.token) return null;
  const s = await getPreapproval(gw.token, subscriptionId).catch(() => null);
  return s?.init_point ?? null;
}
