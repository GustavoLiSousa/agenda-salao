"use client";

import { useActionState, useState } from "react";
import { Button, Notice, inputClass } from "@/components/ui";
import type { AdminSupportState } from "./actions";

/** Troca a situação do chamado ou da ideia. */
export function StatusForm({
  action,
  id,
  current,
  choices,
}: {
  action: (prev: AdminSupportState, fd: FormData) => Promise<AdminSupportState>;
  id: number;
  current: string;
  choices: { value: string; label: string }[];
}) {
  const [state, submit, pending] = useActionState<AdminSupportState, FormData>(action, {});
  const [value, setValue] = useState(choices.some((c) => c.value === current) ? current : "");
  return (
    <form action={submit} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-stone-700 dark:text-stone-300">Situação</span>
        <select name="status" className={inputClass} value={value} onChange={(e) => setValue(e.target.value)}>
          {!value && <option value="">Escolha...</option>}
          {choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      {state.error && <Notice kind="error">{state.error}</Notice>}
      <Button disabled={pending || !value || value === current}>{pending ? "Salvando..." : "Salvar situação"}</Button>
    </form>
  );
}
