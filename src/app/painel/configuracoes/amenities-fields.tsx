"use client";

import { useState } from "react";
import { inputClass } from "@/components/ui";
import { AMENITIES, PARKING, PAYMENT_METHODS } from "@/lib/amenities";
import { AmenityIcon } from "@/components/amenity-icons";

const chip =
  "flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 px-3 py-2 text-sm transition has-[:checked]:border-stone-900 has-[:checked]:bg-stone-900 has-[:checked]:text-white dark:border-stone-700 dark:has-[:checked]:border-stone-100 dark:has-[:checked]:bg-stone-100 dark:has-[:checked]:text-stone-900";

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2 sm:col-span-2">
      <legend className="mb-1 text-sm font-medium text-stone-700 dark:text-stone-300">{title}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

export function AmenitiesFields({
  amenities,
  parking,
  parkingNote,
  payments,
  note,
}: {
  amenities: string[];
  parking: string;
  parkingNote: string;
  payments: string[];
  note: string;
}) {
  const [park, setPark] = useState(parking);
  return (
    <>
      <Group title="Comodidades">
        {AMENITIES.map((a) => (
          <label key={a.key} className={chip}>
            <input type="checkbox" name="amenities" value={a.key} defaultChecked={amenities.includes(a.key)} className="sr-only" />
            <AmenityIcon name={a.icon} size={18} /> {a.label}
          </label>
        ))}
      </Group>

      <Group title="Estacionamento">
        {PARKING.map((p) => (
          <label key={p.key} className={chip}>
            <input
              type="radio"
              name="parking"
              value={p.key}
              checked={park === p.key}
              onChange={() => setPark(p.key)}
              className="sr-only"
            />
            {p.label}
          </label>
        ))}
        {park === "pago" && (
          <input
            name="parking_note"
            defaultValue={parkingNote}
            maxLength={60}
            placeholder="Valor (opcional). Ex.: R$ 10 a hora"
            className={`${inputClass} w-full`}
          />
        )}
      </Group>

      <Group title="Formas de pagamento">
        {PAYMENT_METHODS.map((p) => (
          <label key={p.key} className={chip}>
            <input type="checkbox" name="payment_methods" value={p.key} defaultChecked={payments.includes(p.key)} className="sr-only" />
            <AmenityIcon name={p.icon} size={18} /> {p.label}
          </label>
        ))}
      </Group>

      <label className="flex flex-col gap-1.5 sm:col-span-2">
        <span className="text-sm font-medium text-stone-700 dark:text-stone-300">Observação (opcional)</span>
        <input
          name="amenities_note"
          defaultValue={note}
          maxLength={200}
          placeholder="Ex.: senha do Wi-Fi na recepção · parcelamos acima de R$ 200"
          className={inputClass}
        />
      </label>
    </>
  );
}
