"use client";

import { useState, type ReactNode } from "react";

/**
 * Duas abas no mesmo formulário: "Preço e dados" e "Recursos".
 * A aba de recursos abre em tela cheia (os campos continuam no formulário).
 */
export function PlanTabs({ name, dados, recursos, count }: { name: string; dados: ReactNode; recursos: ReactNode; count: number }) {
  const [tab, setTab] = useState<"dados" | "recursos">("dados");
  const btn = (on: boolean) =>
    `rounded-xl px-4 py-2 text-sm font-semibold transition ${
      on ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
    }`;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-1 rounded-2xl border border-stone-200 p-1 dark:border-stone-800">
        <button type="button" className={btn(tab === "dados")} onClick={() => setTab("dados")}>
          Preço e dados
        </button>
        <button type="button" className={btn(tab === "recursos")} onClick={() => setTab("recursos")}>
          Recursos <span className="opacity-60">({count})</span> ⤢
        </button>
      </div>
      <div className={tab === "dados" ? "" : "hidden"}>{dados}</div>
      <div
        className={
          tab === "recursos"
            ? "fixed inset-0 z-50 overflow-y-auto bg-white p-5 sm:p-8 dark:bg-stone-950"
            : "hidden"
        }
        role={tab === "recursos" ? "dialog" : undefined}
        aria-label={`Recursos do plano ${name}`}
      >
        <div className="mx-auto flex max-w-5xl flex-col gap-5">
          <div className="sticky top-0 z-10 -mx-5 flex items-center justify-between gap-3 border-b border-stone-200 bg-white/95 px-5 py-3 backdrop-blur sm:-mx-8 sm:px-8 dark:border-stone-800 dark:bg-stone-950/95">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">Plano {name}</p>
              <h2 className="font-display text-2xl font-semibold">Recursos liberados</h2>
            </div>
            <button
              type="button"
              onClick={() => setTab("dados")}
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white dark:bg-stone-100 dark:text-stone-900"
            >
              Concluir ✓
            </button>
          </div>
          {recursos}
          <p className="text-xs text-stone-500">As mudanças só valem depois de tocar em &quot;Salvar&quot; no fim do plano.</p>
        </div>
      </div>
    </div>
  );
}
