"use client";

import { useState } from "react";

const HOURS = Array.from({ length: 16 }, (_, i) => String(i + 7).padStart(2, "0")); // 07 a 22
const MINUTES = ["00", "10", "15", "20", "30", "40", "45", "50"];

const btn = (on: boolean) =>
  `rounded-lg border py-2 text-sm font-medium tabular-nums transition active:scale-95 ${
    on
      ? "border-stone-900 bg-stone-900 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900"
      : "border-stone-300 bg-white hover:border-stone-500 dark:border-stone-700 dark:bg-stone-900"
  }`;

/**
 * Escolher a hora com toques, sem o relógio do celular.
 * Com `free`, mostra primeiro os horários livres do dia; "Outro horário" abre horas e minutos para encaixe.
 * Sem `free`, mostra direto horas e minutos. Envia o valor "HH:MM" no campo `name`.
 */
export function TimePicker({
  name,
  label,
  value: controlled,
  defaultValue = "",
  onChange,
  free,
}: {
  name: string;
  label: string;
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  /** horários livres do dia; null = carregando; undefined = não mostrar a lista */
  free?: string[] | null;
}) {
  const [own, setOwn] = useState(defaultValue);
  const value = controlled ?? own;
  const set = (v: string) => {
    if (controlled === undefined) setOwn(v);
    onChange?.(v);
  };
  const withFree = free !== undefined;
  const inFree = !!value && !!free?.includes(value);
  const [manual, setManual] = useState(!withFree || (!!value && free !== null && !inFree));
  const [h, m] = value ? value.split(":") : ["", ""];

  return (
    <div className="flex flex-col gap-2">
      <input type="hidden" name={name} value={value} />
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-stone-700 dark:text-stone-300">{label}</span>
        <span className="font-display text-xl font-semibold tabular-nums">{value || "--:--"}</span>
      </div>

      {withFree && (
        <div>
          <p className="mb-1.5 text-xs text-stone-500">Horários livres neste dia:</p>
          {free === null ? (
            <p className="text-sm text-stone-400">Carregando...</p>
          ) : free.length === 0 ? (
            <p className="text-sm text-stone-400">Nenhum livre pelas regras da agenda. Use “Outro horário” para encaixar.</p>
          ) : (
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
              {free.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    set(t);
                    setManual(false);
                  }}
                  className={btn(t === value)}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => setManual(!manual)}
            className="mt-2 text-sm font-medium text-brand-700 dark:text-brand-300"
          >
            {manual ? "Fechar outro horário ▴" : "Outro horário (encaixe) ▾"}
          </button>
        </div>
      )}

      {manual && (
        <div className="flex flex-col gap-2 rounded-xl bg-stone-50 p-2.5 dark:bg-stone-950/40">
          <p className="text-xs text-stone-500">Hora</p>
          <div className="grid grid-cols-6 gap-1.5">
            {HOURS.map((x) => (
              <button key={x} type="button" onClick={() => set(`${x}:${m || "00"}`)} className={btn(x === h)}>
                {x}h
              </button>
            ))}
          </div>
          <p className="text-xs text-stone-500">Minutos</p>
          <div className="grid grid-cols-4 gap-1.5">
            {MINUTES.map((x) => (
              <button key={x} type="button" onClick={() => set(`${h || "09"}:${x}`)} className={btn(x === m)}>
                :{x}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
