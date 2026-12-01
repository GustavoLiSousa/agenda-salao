import Link from "next/link";
import { PERIODS, type PeriodKey } from "@/lib/reports";

const chip = (on: boolean) =>
  `shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold transition ${
    on
      ? "bg-gradient-to-r from-fuchsia-600 to-rose-500 text-white shadow"
      : "border border-stone-300 text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
  }`;
const dateInput =
  "rounded-lg border border-stone-300 bg-white px-2 py-1.5 dark:border-stone-700 dark:bg-stone-900";

/** Atalhos de período (Hoje, Esta semana, Este mês...) + escolher datas. */
export function PeriodPicker({
  path,
  period,
}: {
  path: string;
  period: { key: PeriodKey; from: string; to: string };
}) {
  return (
    <div className="flex flex-col gap-3 print:hidden">
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {PERIODS.filter((p) => p.key !== "personalizado").map((p) => (
          <Link key={p.key} href={`${path}?p=${p.key}`} className={chip(period.key === p.key)}>
            {p.label}
          </Link>
        ))}
      </div>
      <form className="flex flex-wrap items-end gap-2 text-sm" action={path}>
        <input type="hidden" name="p" value="personalizado" />
        <label className="flex flex-col gap-1">
          <span className="text-xs text-stone-500">De</span>
          <input type="date" name="de" defaultValue={period.from} className={dateInput} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-stone-500">Até</span>
          <input type="date" name="ate" defaultValue={period.to} className={dateInput} />
        </label>
        <button className={`rounded-lg px-3 py-1.5 ${chip(period.key === "personalizado")}`}>Ver</button>
      </form>
    </div>
  );
}

export const periodQuery = (period: { key: PeriodKey; from: string; to: string }) =>
  new URLSearchParams({
    p: period.key,
    ...(period.key === "personalizado" ? { de: period.from, ate: period.to } : {}),
  }).toString();

export const rangeLabel = (from: string, to: string) => {
  const f = (d: string) =>
    new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${d}T12:00:00Z`),
    );
  return from === to ? f(from) : `${f(from)} a ${f(to)}`;
};
