"use client";

import { useState } from "react";
import { Button, Field } from "@/components/ui";
import { HourTapPicker } from "@/components/hour-tap-picker";
import { saveDayHours } from "./actions";

type Period = { start_time: string; end_time: string };

const hhmm = (t: string) => t.slice(0, 5);
const text = (list: Period[]) =>
  list.length ? list.map((p) => `${hhmm(p.start_time)} às ${hhmm(p.end_time)}`).join(" e ") : "folga";
const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/**
 * Escolhe o dia e o expediente só daquele dia. Ao trocar o dia, os campos vêm preenchidos
 * com o que já vale nele (a exceção salva ou o horário normal da semana).
 */
export function DayHoursForm({
  professionalId,
  today,
  initialDay,
  weekly,
  overrides,
}: {
  professionalId: string;
  today: string;
  initialDay: string;
  /** horário fixo, por dia da semana (0 = domingo) */
  weekly: Period[][];
  /** exceções já salvas, por data AAAA-MM-DD */
  overrides: Record<string, Period[]>;
}) {
  const [day, setDay] = useState(initialDay);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(day);
  const normal = valid ? weekly[weekdayOf(day)] : [];
  const current = (valid && overrides[day]) || normal;
  const [two, setTwo] = useState(current.length > 1);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [p1, p2] = current;

  return (
    <form action={saveDayHours} className="flex flex-col gap-4">
      <input type="hidden" name="professional_id" value={professionalId} />
      <Field
        label="Dia"
        name="day"
        type="date"
        min={today}
        value={day}
        onChange={(e) => {
          const d = e.target.value;
          setDay(d);
          const list = (/^\d{4}-\d{2}-\d{2}$/.test(d) && overrides[d]) || (d ? weekly[weekdayOf(d)] : []);
          setTwo((list ?? []).length > 1);
        }}
        required
      />
      {valid && (
        <p className="-mt-2 text-xs text-stone-500">
          Horário normal desse dia da semana: <b>{text(normal)}</b>
          {overrides[day] && (
            <>
              {" "}
              · já mudado para <b>{text(overrides[day])}</b>
            </>
          )}
        </p>
      )}

      {/* key: ao trocar o dia, os campos voltam com o horário daquele dia */}
      <div key={day} className="flex flex-col gap-3">
        <HourTapPicker
          label={two ? "Entrada (1º período)" : "Entrada"}
          name="start1"
          defaultValue={p1 ? hhmm(p1.start_time) : "09:00"}
          open={openKey === "start1"}
          onOpen={(o) => setOpenKey(o ? "start1" : null)}
        />
        <HourTapPicker
          label={two ? "Saída (1º período)" : "Saída"}
          name="end1"
          defaultValue={p1 ? hhmm(p1.end_time) : "18:00"}
          endOfDay
          open={openKey === "end1"}
          onOpen={(o) => setOpenKey(o ? "end1" : null)}
        />
        {two ? (
          <div className="flex flex-col gap-3">
            <HourTapPicker
              label="Volta (2º período)"
              name="start2"
              defaultValue={p2 ? hhmm(p2.start_time) : "13:00"}
              open={openKey === "start2"}
              onOpen={(o) => setOpenKey(o ? "start2" : null)}
            />
            <HourTapPicker
              label="Saída (2º período)"
              name="end2"
              defaultValue={p2 ? hhmm(p2.end_time) : "18:00"}
              endOfDay
              open={openKey === "end2"}
              onOpen={(o) => setOpenKey(o ? "end2" : null)}
            />
            <button
              type="button"
              onClick={() => setTwo(false)}
              className="self-start text-sm text-stone-500 underline"
            >
              Tirar a pausa (trabalhar direto)
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setTwo(true)}
            className="self-start rounded-xl border border-dashed border-stone-300 px-3 py-2 text-sm text-stone-500 hover:border-stone-500 dark:border-stone-700"
          >
            + Ter uma pausa (almoço) nesse dia
          </button>
        )}
      </div>

      <Button className="self-start">Salvar expediente desse dia</Button>
      <p className="-mt-2 text-xs text-stone-500">
        Vale só para esse dia: as outras semanas continuam com o horário normal. Os clientes já veem os novos horários no
        link de agendamento (se a agenda dessa data já estiver aberta).
      </p>
    </form>
  );
}
