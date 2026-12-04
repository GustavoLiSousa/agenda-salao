"use client";

import { useState } from "react";

type Day = { on: boolean; start: string; end: string; pause: boolean; pauseStart: string; pauseEnd: string };

const WEEK = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
// horários de 30 em 30 minutos, das 05:00 às 23:30
const TIMES = Array.from({ length: 38 }, (_, i) => {
  const m = 5 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});

const PRESETS: { label: string; days: number[]; start: string; end: string }[] = [
  { label: "Seg a sex · 9h às 18h", days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00" },
  { label: "Ter a sáb · 9h às 19h", days: [2, 3, 4, 5, 6], start: "09:00", end: "19:00" },
  { label: "Seg a sáb · 8h às 20h", days: [1, 2, 3, 4, 5, 6], start: "08:00", end: "20:00" },
];

function TimeSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const options = TIMES.includes(value) ? TIMES : [...TIMES, value].sort();
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm tabular-nums dark:border-stone-700 dark:bg-stone-900"
    >
      {options.map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </select>
  );
}

/**
 * Horário de trabalho simples: liga o dia, escolhe entrada e saída, e (se quiser)
 * uma pausa, como o almoço. Atalhos prontos e "copiar para todos".
 * Gera os mesmos campos que o servidor já entende (start1/end1 e start2/end2).
 */
export function HoursEditor({ initial }: { initial: { weekday: number; start: string; end: string }[] }) {
  const [days, setDays] = useState<Day[]>(() =>
    WEEK.map((_, d) => {
      const rows = initial.filter((r) => r.weekday === d).sort((a, b) => a.start.localeCompare(b.start));
      if (!rows.length) return { on: false, start: "09:00", end: "18:00", pause: false, pauseStart: "12:00", pauseEnd: "13:00" };
      return {
        on: true,
        start: rows[0].start,
        end: rows[rows.length - 1].end,
        pause: rows.length > 1,
        pauseStart: rows.length > 1 ? rows[0].end : "12:00",
        pauseEnd: rows.length > 1 ? rows[1].start : "13:00",
      };
    }),
  );
  const set = (d: number, patch: Partial<Day>) => setDays((all) => all.map((x, i) => (i === d ? { ...x, ...patch } : x)));
  const firstOn = days.findIndex((d) => d.on);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() =>
              setDays((all) =>
                all.map((x, i) => ({ ...x, on: p.days.includes(i), start: p.start, end: p.end, pause: false })),
              )
            }
            className="rounded-full border border-stone-300 px-3 py-1.5 text-xs font-medium hover:border-stone-500 dark:border-stone-700"
          >
            {p.label}
          </button>
        ))}
        {firstOn >= 0 && (
          <button
            type="button"
            onClick={() => setDays((all) => all.map((x) => (x.on ? { ...all[firstOn], on: true } : x)))}
            className="rounded-full border border-dashed border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-600 hover:border-stone-500 dark:border-stone-700 dark:text-stone-300"
          >
            Copiar {SHORT[firstOn]} para os dias marcados
          </button>
        )}
      </div>

      <ul className="flex flex-col divide-y divide-stone-100 dark:divide-stone-800">
        {days.map((d, i) => (
          <li key={i} className="flex flex-col gap-2 py-2.5">
            {/* campos que o servidor lê */}
            {d.on && <input type="hidden" name={`on_${i}`} value="on" />}
            <input type="hidden" name={`start1_${i}`} value={d.start} />
            <input type="hidden" name={`end1_${i}`} value={d.pause ? d.pauseStart : d.end} />
            <input type="hidden" name={`start2_${i}`} value={d.pause ? d.pauseEnd : ""} />
            <input type="hidden" name={`end2_${i}`} value={d.pause ? d.end : ""} />

            <div className="flex flex-wrap items-center gap-2 text-sm">
              <button
                type="button"
                role="switch"
                aria-checked={d.on}
                onClick={() => set(i, { on: !d.on })}
                className={`relative h-6 w-10 shrink-0 rounded-full transition ${d.on ? "bg-emerald-500" : "bg-stone-300 dark:bg-stone-700"}`}
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${d.on ? "left-[1.125rem]" : "left-0.5"}`}
                />
              </button>
              <span className="w-20 font-medium">{WEEK[i]}</span>
              {d.on ? (
                <>
                  <TimeSelect label={`${WEEK[i]}: entrada`} value={d.start} onChange={(v) => set(i, { start: v })} />
                  <span className="text-stone-400">às</span>
                  <TimeSelect label={`${WEEK[i]}: saída`} value={d.end} onChange={(v) => set(i, { end: v })} />
                  <label className="ml-auto flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-400">
                    <input type="checkbox" checked={d.pause} onChange={(e) => set(i, { pause: e.target.checked })} />
                    Pausa / almoço
                  </label>
                </>
              ) : (
                <span className="text-stone-400">Folga</span>
              )}
            </div>
            {d.on && d.pause && (
              <div className="flex flex-wrap items-center gap-2 pl-[7.5rem] text-sm text-stone-600 dark:text-stone-400">
                <span>Pausa das</span>
                <TimeSelect label={`${WEEK[i]}: início da pausa`} value={d.pauseStart} onChange={(v) => set(i, { pauseStart: v })} />
                <span>às</span>
                <TimeSelect label={`${WEEK[i]}: fim da pausa`} value={d.pauseEnd} onChange={(v) => set(i, { pauseEnd: v })} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
