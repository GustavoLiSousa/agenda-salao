"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";

const label = (d: string) =>
  new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(`${d}T12:00:00Z`))
    .replace(/\./g, "");

const step = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

/**
 * Navegação de dias: ‹ dia anterior, data (toque para abrir o calendário), próximo dia ›,
 * pular uma semana e voltar para hoje. `pattern` é o link com "__DIA__" no lugar da data.
 */
export function DayNav({ day, today, pattern }: { day: string; today: string; pattern: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const to = (d: string) => pattern.replace("__DIA__", d);
  const btn =
    "flex h-10 min-w-10 items-center justify-center rounded-xl border border-stone-200 bg-white px-2 text-sm font-semibold text-stone-700 transition hover:border-stone-400 active:scale-95 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-200";
  const open = () => {
    const el = input.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
      el.click();
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <Link href={to(step(day, -7))} replace scroll={false} className={`${btn} hidden sm:flex`} aria-label="Semana anterior">
        «
      </Link>
      <Link href={to(step(day, -1))} replace scroll={false} className={btn} aria-label="Dia anterior">
        ‹
      </Link>
      <div className="relative min-w-0 flex-1">
        <button
          type="button"
          onClick={open}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-fuchsia-600 to-rose-500 px-3 text-sm font-semibold text-white shadow-md shadow-fuchsia-500/20"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
            <path d="M7 3v3M17 3v3M3.5 9h17M5 5h14a1.5 1.5 0 0 1 1.5 1.5V19A1.5 1.5 0 0 1 19 20.5H5A1.5 1.5 0 0 1 3.5 19V6.5A1.5 1.5 0 0 1 5 5Z" />
          </svg>
          <span className="truncate first-letter:uppercase">{day === today ? `Hoje, ${label(day)}` : label(day)}</span>
        </button>
        <input
          ref={input}
          type="date"
          value={day}
          aria-label="Escolher data"
          onChange={(e) => e.target.value && router.replace(to(e.target.value), { scroll: false })}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
          tabIndex={-1}
        />
      </div>
      <Link href={to(step(day, 1))} replace scroll={false} className={btn} aria-label="Próximo dia">
        ›
      </Link>
      <Link href={to(step(day, 7))} replace scroll={false} className={`${btn} hidden sm:flex`} aria-label="Próxima semana">
        »
      </Link>
      {day !== today && (
        <Link href={to(today)} replace scroll={false} className={btn}>
          Hoje
        </Link>
      )}
    </div>
  );
}
