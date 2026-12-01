"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PaymentUserError, chargeCheckout, paymentErrorMessage, serverDb, syncCheckout } from "@/lib/payments/server";
import { reportError } from "@/lib/report-error";

export type PayState = { error?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Gera o PIX ou manda para a página segura do cartão. */
export async function payAction(_: PayState, formData: FormData): Promise<PayState> {
  const slug = String(formData.get("slug") ?? "");
  const id = String(formData.get("id") ?? "");
  const method = formData.get("method") === "CREDIT_CARD" ? "CREDIT_CARD" : "PIX";
  if (!UUID.test(id)) return { error: "Pagamento não encontrado." };
  let target: string | undefined;
  try {
    const h = await headers();
    const baseUrl = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
    const r = await chargeCheckout(serverDb(), id, { email: String(formData.get("email") ?? ""), method, baseUrl });
    target = r.redirect;
  } catch (e) {
    const msg = paymentErrorMessage(e);
    if (!(e instanceof PaymentUserError))
      await reportError({ source: "servidor", message: `Cobrança: ${(e as Error).message}`, path: `/${slug}/pagar` });
    return { error: msg };
  }
  if (target) redirect(target);
  revalidatePath(`/${slug}/pagar/${id}`);
  redirect(`/${slug}/pagar/${id}`);
}

/** "Já paguei": confere no banco na hora. */
export async function checkPaidAction(formData: FormData) {
  const slug = String(formData.get("slug") ?? "");
  const id = String(formData.get("id") ?? "");
  if (UUID.test(id)) {
    try {
      await syncCheckout(serverDb(), id);
    } catch {}
  }
  redirect(`/${slug}/pagar/${id}?conferido=1`);
}

/** Cliente desiste do carrinho (pacote/clube). */
export async function cancelCheckoutAction(formData: FormData) {
  const slug = String(formData.get("slug") ?? "");
  const id = String(formData.get("id") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_my_checkout", { p_id: id });
  if (error) redirect(`/${slug}/pagar/${id}?erro=${encodeURIComponent(error.message)}`);
  redirect(`/minha-conta/salao/${slug}`);
}
