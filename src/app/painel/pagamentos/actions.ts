"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/session";
import { authorizeUrl } from "@/lib/payments/mercadopago";
import { cancelMembership, isPaymentsReady, paymentErrorMessage, paymentsSecret, serverDb, signState } from "@/lib/payments/server";

function fail(message: string): never {
  redirect(`/painel/pagamentos?erro=${encodeURIComponent(message)}`);
}

async function origin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}

/** Leva o dono para autorizar o app na conta Mercado Pago dele. */
export async function connectMpAction() {
  const { membership } = await requireOwner();
  if (!isPaymentsReady()) fail("Os pagamentos ainda não foram ligados pelo administrador do sistema.");
  redirect(authorizeUrl(signState(membership.salon.id), `${await origin()}/api/pagamentos/mercadopago/conectar`));
}

/** Pausa os pagamentos pelo app (apaga os tokens guardados). */
export async function disableAccountAction() {
  const { membership } = await requireOwner();
  const { error } = await serverDb().rpc("server_disable_payment_account", {
    p_secret: paymentsSecret(),
    p_salon: membership.salon.id,
  });
  if (error) fail(error.message);
  revalidatePath("/painel", "layout");
  redirect("/painel/pagamentos?ok=pausado");
}

/** Marca que o dono chamou o cliente do carrinho parado. */
export async function markRecoveryAction(formData: FormData) {
  const { supabase } = await requireOwner();
  await supabase.rpc("mark_checkout_recovery", { p_id: String(formData.get("id") ?? "") });
  revalidatePath("/painel/pagamentos");
}

/** Dono cancela a assinatura de um cliente do clube. */
export async function cancelMemberAction(formData: FormData) {
  const { supabase, membership } = await requireOwner();
  const id = String(formData.get("id") ?? "");
  const { data: m } = await supabase
    .from("club_memberships")
    .select("id, salon_id, gateway_subscription_id")
    .eq("id", id)
    .eq("salon_id", membership.salon.id)
    .maybeSingle<{ id: string; salon_id: string; gateway_subscription_id: string | null }>();
  if (!m) fail("Assinatura não encontrada.");
  try {
    await cancelMembership(serverDb(), m.id, m.salon_id, m.gateway_subscription_id);
  } catch (e) {
    fail(paymentErrorMessage(e));
  }
  revalidatePath("/painel/pagamentos");
  redirect("/painel/pagamentos?ok=clube");
}
