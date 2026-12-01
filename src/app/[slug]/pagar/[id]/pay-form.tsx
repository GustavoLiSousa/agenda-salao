"use client";

import { useActionState, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { payAction, type PayState } from "./actions";

/** E-mail + forma de pagamento. Clube: só cartão (cobrança mensal automática). */
export function PayForm({
  slug,
  id,
  kind,
  email,
}: {
  slug: string;
  id: string;
  kind: "deposit" | "package" | "club";
  email?: string;
}) {
  const [state, action, pending] = useActionState<PayState, FormData>(payAction, {});
  const [method, setMethod] = useState<"PIX" | "CREDIT_CARD">(kind === "club" ? "CREDIT_CARD" : "PIX");
  const opt = (on: boolean) =>
    `flex-1 rounded-xl border px-3 py-3 text-sm font-medium transition ${
      on
        ? "border-stone-900 bg-stone-900 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900"
        : "border-stone-300 bg-white dark:border-stone-700 dark:bg-stone-900"
    }`;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="method" value={method} />
      {kind !== "club" && (
        <div className="flex gap-2" role="radiogroup" aria-label="Forma de pagamento">
          <button type="button" role="radio" aria-checked={method === "PIX"} className={opt(method === "PIX")} onClick={() => setMethod("PIX")}>
            PIX
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={method === "CREDIT_CARD"}
            className={opt(method === "CREDIT_CARD")}
            onClick={() => setMethod("CREDIT_CARD")}
          >
            Cartão de crédito
          </button>
        </div>
      )}
      <Field
        label="Seu e-mail"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={email ?? ""}
        placeholder="voce@email.com"
        hint="O Mercado Pago manda o comprovante para este e-mail."
        required
      />
      {state.error && <Notice kind="error">{state.error}</Notice>}
      <Button disabled={pending} className="rounded-2xl py-4 text-base">
        {pending
          ? "Gerando..."
          : kind === "club"
            ? "Assinar com cartão"
            : method === "PIX"
              ? "Gerar PIX"
              : "Pagar com cartão"}
      </Button>
      <p className="text-center text-xs text-stone-500">
        {method === "CREDIT_CARD"
          ? "Você digita o cartão na página segura do Mercado Pago. O app não vê os dados do cartão."
          : "Pagamento processado pelo Mercado Pago."}
        {kind === "club" && " As próximas mensalidades são cobradas sozinhas no mesmo cartão. Cancele quando quiser."}
      </p>
    </form>
  );
}
