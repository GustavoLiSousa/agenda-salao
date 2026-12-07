"use client";

import { useActionState } from "react";
import { formatPhone } from "@/lib/format";
import { revealUser, type PrivateData } from "./actions";

/** Dados escondidos até o ADM pedir para ver. */
export function Reveal({ userId, maskedEmail, maskedPhone }: { userId: string; maskedEmail: string; maskedPhone: string }) {
  const [state, submit, pending] = useActionState<PrivateData, FormData>(revealUser, {});
  const open = !!state.email;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <dl className="grid gap-2 sm:grid-cols-2">
        <div>
          <dt className="text-xs uppercase tracking-wider text-stone-500">E-mail</dt>
          <dd className="break-all font-medium">{open ? state.email : maskedEmail}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-stone-500">Telefone da conta</dt>
          <dd className="font-medium">{open ? (state.phone ? formatPhone(state.phone) : "não informado") : maskedPhone || "—"}</dd>
        </div>
      </dl>
      {open && (state.client_phones ?? []).length > 0 && (
        <ul className="text-xs text-stone-600 dark:text-stone-400">
          {(state.client_phones ?? []).map((c, i) => (
            <li key={i}>
              Telefone no {c.salon}: {formatPhone(c.phone)}
            </li>
          ))}
        </ul>
      )}
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      {!open && (
        <form action={submit}>
          <input type="hidden" name="user_id" value={userId} />
          <button
            disabled={pending}
            className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-stone-800"
          >
            {pending ? "Abrindo..." : "👁 Mostrar dados completos"}
          </button>
          <span className="ml-2 text-xs text-stone-500">Fica registrado no histórico abaixo.</span>
        </form>
      )}
    </div>
  );
}
