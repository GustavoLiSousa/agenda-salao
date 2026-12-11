"use client";

import { useState } from "react";
import { Button, Field } from "@/components/ui";
import { TimePicker } from "@/components/time-picker";
import { addAbsence } from "./actions";

const REASONS = ["Folga", "Médico", "Curso", "Férias", "Imprevisto"];

const chip =
  "cursor-pointer rounded-full border border-stone-300 px-3 py-1.5 text-sm has-[:checked]:border-stone-900 has-[:checked]:bg-stone-900 has-[:checked]:text-white dark:border-stone-700 dark:has-[:checked]:border-stone-100 dark:has-[:checked]:bg-stone-100 dark:has-[:checked]:text-stone-900";

/** Registrar ausência em poucos toques: dia, dia inteiro ou horas, e o motivo. */
export function AbsenceForm({ professionalId, today }: { professionalId: string; today: string }) {
  const [kind, setKind] = useState<"dia" | "horas">("dia");
  const [many, setMany] = useState(false);
  return (
    <form action={addAbsence} className="flex flex-col gap-4">
      <input type="hidden" name="professional_id" value={professionalId} />
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["dia", "Dia inteiro"],
            ["horas", "Só algumas horas"],
          ] as const
        ).map(([k, l]) => (
          <label key={k} className={chip}>
            <input
              type="radio"
              name="kind"
              value={k}
              checked={kind === k}
              onChange={() => setKind(k)}
              className="sr-only"
            />
            {l}
          </label>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={many ? "De" : "Dia"} name="start_day" type="date" min={today} defaultValue={today} required />
        {many ? (
          <Field label="Até" name="end_day" type="date" min={today} required />
        ) : (
          <button
            type="button"
            onClick={() => setMany(true)}
            className="self-end rounded-xl border border-dashed border-stone-300 px-3 py-2.5 text-sm text-stone-500 hover:border-stone-500 dark:border-stone-700"
          >
            + Vários dias seguidos
          </button>
        )}
        {kind === "horas" && (
          <>
            <TimePicker label="Das" name="start_time" defaultValue="09:00" />
            <TimePicker label="Até" name="end_time" defaultValue="12:00" />
          </>
        )}
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium text-stone-700 dark:text-stone-300">Motivo</legend>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r, i) => (
            <label key={r} className={chip}>
              <input type="radio" name="reason" value={r} defaultChecked={i === 0} className="sr-only" />
              {r}
            </label>
          ))}
        </div>
      </fieldset>
      <Button className="self-start">Registrar ausência</Button>
      <p className="-mt-2 text-xs text-stone-500">
        Nesse período ninguém consegue agendar com você. Quem já está marcado continua marcado: avisamos se houver algum.
      </p>
    </form>
  );
}
