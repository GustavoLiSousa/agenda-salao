"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { Pending, PayMethod } from "@/lib/caixa";
import { PAY_METHODS } from "@/lib/caixa";
import { registerPaymentsBulk, setStatus, type BulkPaymentState } from "../actions";
import { MethodPicker } from "../baixa-form";

const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const RETURN = "/painel/agenda/sem-baixa";

export type Row = Pending & { day: string; time: string };

/**
 * Lista "Sem baixa" com seleção: marca vários atendimentos e dá baixa em todos
 * de uma vez na mesma forma de pagamento (valor cheio, sem desconto nem caixinha).
 */
export function SemBaixaLista({
  rows,
  days,
  showMoney,
  showPro,
}: {
  rows: Row[];
  days: { key: string; title: string }[];
  showMoney: boolean;
  showPro: boolean;
}) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [method, setMethod] = useState<PayMethod | "">("");
  const [state, action, pending] = useActionState<BulkPaymentState, FormData>(registerPaymentsBulk, {});

  // depois de enviar, o que deu certo some da lista (o servidor recarrega)
  const visible = new Set(rows.map((r) => r.id));
  const chosen = [...sel].filter((id) => visible.has(id));
  const chosenRows = rows.filter((r) => sel.has(r.id));
  const total = chosenRows.reduce((n, r) => n + r.price_cents, 0);
  const failedMap = new Map((state.failed ?? []).map((f) => [f.id, f.error]));

  const toggle = (ids: string[], on: boolean) =>
    setSel((s) => {
      const n = new Set(s);
      for (const id of ids) {
        if (on) n.add(id);
        else n.delete(id);
      }
      return n;
    });
  const allIds = rows.map((r) => r.id);
  const allOn = chosen.length === rows.length && rows.length > 0;
  const methodName = PAY_METHODS.find((m) => m.key === method)?.label;

  return (
    <div className={`flex flex-col gap-4 ${chosen.length ? "pb-64" : ""}`}>
      <label className="flex w-fit cursor-pointer items-center gap-2 rounded-full border border-stone-200 bg-white px-3 py-1.5 text-sm font-semibold dark:border-stone-800 dark:bg-stone-900">
        <input
          type="checkbox"
          className="size-4 accent-amber-500"
          checked={allOn}
          onChange={(e) => toggle(allIds, e.target.checked)}
        />
        Selecionar todos para dar baixa de uma vez
      </label>

      {state.failed && state.failed.length > 0 && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {state.done ? `${state.done} ${state.done === 1 ? "baixa registrada" : "baixas registradas"}. ` : ""}
          {state.failed.length === 1 ? "1 não foi" : `${state.failed.length} não foram`}: veja o motivo em vermelho
          na lista.
        </p>
      )}

      {days.map((d) => {
        const dayRows = rows.filter((r) => r.day === d.key);
        if (!dayRows.length) return null;
        const dayIds = dayRows.map((r) => r.id);
        const dayOn = dayIds.every((id) => sel.has(id));
        return (
          <section key={d.key} className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500">{d.title}</h2>
              <button
                type="button"
                onClick={() => toggle(dayIds, !dayOn)}
                className="text-xs font-semibold text-amber-700 dark:text-amber-400"
              >
                {dayOn ? "Tirar o dia" : "Selecionar o dia"}
              </button>
            </div>
            <ul className="flex flex-col gap-2">
              {dayRows.map((r) => {
                const who = r.for_name ? `${r.for_name} (de ${r.client_name.split(/\s+/)[0]})` : r.client_name;
                const on = sel.has(r.id);
                const err = failedMap.get(r.id);
                return (
                  <li
                    key={r.id}
                    className={`flex flex-col gap-1 rounded-2xl border bg-white px-3 py-2.5 dark:bg-stone-900 ${
                      err
                        ? "border-red-300 dark:border-red-900"
                        : on
                          ? "border-amber-500 ring-1 ring-amber-500"
                          : "border-amber-200 dark:border-amber-900/60"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        aria-label={`Selecionar ${who}`}
                        className="size-5 shrink-0 accent-amber-500"
                        checked={on}
                        onChange={(e) => toggle([r.id], e.target.checked)}
                      />
                      <span className="w-11 shrink-0 font-mono text-sm font-semibold tabular-nums">
                        {r.walk_in ? "⚡" : r.time}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggle([r.id], !on)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <b className="block truncate text-sm">{who}</b>
                        <span className="block truncate text-xs text-stone-500">
                          {r.service_name}
                          {showMoney ? ` · ${brl(r.price_cents)}` : ""}
                          {showPro && r.professional_name ? ` · ${r.professional_name}` : ""}
                          {r.status === "confirmed" ? " · não marcado como atendido" : ""}
                        </span>
                      </button>
                      {r.status === "confirmed" && !r.walk_in && (
                        <form action={setStatus} className="shrink-0">
                          <input type="hidden" name="id" value={r.id} />
                          <input type="hidden" name="status" value="no_show" />
                          <input type="hidden" name="return_to" value={RETURN} />
                          <button className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs dark:border-stone-700">
                            Faltou
                          </button>
                        </form>
                      )}
                      <Link
                        href={`/painel/agenda?data=${r.day}&prof=${r.professional_id}&baixa=${r.id}&volta=sem-baixa`}
                        scroll={false}
                        className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        💰 Dar baixa
                      </Link>
                    </div>
                    {err && <p className="pl-8 text-xs text-red-700 dark:text-red-300">{err}</p>}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {chosen.length > 0 && (
        <form
          action={action}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur dark:border-stone-800 dark:bg-stone-950/95"
        >
          <div className="mx-auto flex max-w-2xl flex-col gap-2.5">
            {chosen.map((id) => (
              <input key={id} type="hidden" name="ids" value={id} />
            ))}
            <input type="hidden" name="return_to" value={RETURN} />
            <div className="flex items-center justify-between gap-2 text-sm">
              <span>
                <b>{chosen.length}</b> {chosen.length === 1 ? "selecionado" : "selecionados"}
                {showMoney ? ` · ${brl(total)}` : ""}
              </span>
              <button type="button" onClick={() => setSel(new Set())} className="text-xs font-semibold text-stone-500">
                Limpar
              </button>
            </div>
            <p className="text-xs font-semibold text-stone-600 dark:text-stone-300">Todos pagaram em:</p>
            <MethodPicker name="method" value={method} onChange={setMethod} />
            <p className="text-xs text-stone-500">
              Valor cheio de cada um, sem desconto nem caixinha. Se algum teve desconto, caixinha ou pagou em duas
              formas, tire da seleção e use o 💰 dele.
            </p>
            {state.error && <p className="text-sm text-red-700 dark:text-red-300">{state.error}</p>}
            <button
              disabled={!method || pending}
              className="rounded-xl bg-amber-500 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
            >
              {pending
                ? "Registrando…"
                : method
                  ? `Dar baixa em ${chosen.length} · ${methodName}${showMoney ? ` · ${brl(total)}` : ""}`
                  : "Escolha a forma de pagamento"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
