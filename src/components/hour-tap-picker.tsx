"use client";

import { useState } from "react";

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0")); // 00 a 23
const MINUTES = ["00", "10", "15", "20", "30", "40", "45", "50"];

const btn = (on: boolean) =>
  `rounded-lg border py-2.5 text-sm font-medium tabular-nums transition active:scale-95 ${
    on
      ? "border-stone-900 bg-stone-900 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900"
      : "border-stone-300 bg-white hover:border-stone-500 dark:border-stone-700 dark:bg-stone-900"
  }`;

/**
 * Hora em dois toques, sem o relógio do celular: toca no campo, escolhe a hora (00 a 23)
 * e depois os minutos. Ao escolher os minutos fecha sozinho; não tem botão de confirmar.
 * `endOfDay` mostra o atalho "23:59 (fim do dia)". Envia "HH:MM" no campo `name`.
 */
export function HourTapPicker({
  name,
  label,
  defaultValue = "",
  endOfDay,
  open,
  onOpen,
}: {
  name: string;
  label: string;
  defaultValue?: string;
  endOfDay?: boolean;
  /** só um seletor aberto por vez: quem usa controla qual está aberto */
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const [value, setValue] = useState(defaultValue);
  const [h, m] = value ? value.split(":") : ["", ""];
  const [step, setStep] = useState<"hora" | "min">("hora");

  return (
    <div className="flex flex-col gap-1.5">
      <input type="hidden" name={name} value={value} />
      <span className="text-sm font-medium text-stone-700 dark:text-stone-300">{label}</span>
      <button
        type="button"
        onClick={() => {
          setStep("hora");
          onOpen(!open);
        }}
        className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left shadow-sm ${
          open
            ? "border-stone-900 ring-4 ring-stone-900/5 dark:border-stone-300"
            : "border-stone-300 bg-white dark:border-stone-700 dark:bg-stone-900"
        }`}
      >
        <span className="font-display text-xl font-semibold tabular-nums">{value || "--:--"}</span>
        <span className="text-xs text-stone-500">{open ? "fechar ▴" : "trocar ▾"}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 rounded-xl bg-stone-50 p-2.5 dark:bg-stone-950/40">
          {step === "hora" ? (
            <>
              <p className="text-xs text-stone-500">1. Escolha a hora</p>
              <div className="grid grid-cols-6 gap-1.5">
                {HOURS.map((x) => (
                  <button
                    key={x}
                    type="button"
                    onClick={() => {
                      setValue(`${x}:${m || "00"}`);
                      setStep("min");
                    }}
                    className={btn(x === h)}
                  >
                    {x}h
                  </button>
                ))}
              </div>
              {endOfDay && (
                <button
                  type="button"
                  onClick={() => {
                    setValue("23:59");
                    onOpen(false);
                  }}
                  className={btn(value === "23:59")}
                >
                  23:59 (fim do dia)
                </button>
              )}
            </>
          ) : (
            <>
              <p className="text-xs text-stone-500">2. Escolha os minutos ({h}h)</p>
              <div className="grid grid-cols-4 gap-1.5">
                {MINUTES.map((x) => (
                  <button
                    key={x}
                    type="button"
                    onClick={() => {
                      setValue(`${h}:${x}`);
                      onOpen(false);
                    }}
                    className={btn(x === m)}
                  >
                    {h}:{x}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setStep("hora")} className="self-start text-xs text-stone-500 underline">
                ‹ voltar para a hora
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
