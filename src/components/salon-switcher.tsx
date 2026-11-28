"use client";

import { useRef } from "react";

/** Lista para trocar de salão. Aparece só para quem tem mais de um. */
export function SalonSwitcher({
  current,
  salons,
  action,
}: {
  current: string;
  salons: { id: string; name: string; role: string }[];
  action: (formData: FormData) => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} action={action}>
      <label className="sr-only" htmlFor="trocar-salao">
        Trocar de salão
      </label>
      <select
        id="trocar-salao"
        name="salon_id"
        defaultValue={current}
        onChange={() => form.current?.requestSubmit()}
        className="max-w-[9rem] truncate rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs font-medium sm:max-w-[12rem] dark:border-stone-700 dark:bg-stone-900"
      >
        {salons.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name} {s.role === "owner" ? "(dono)" : "(equipe)"}
          </option>
        ))}
      </select>
    </form>
  );
}
