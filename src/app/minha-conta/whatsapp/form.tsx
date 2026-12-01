"use client";

import { useActionState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { saveWhatsapp, type PhoneState } from "../actions";

export function PhoneForm({ next, name }: { next: string; name: string }) {
  const [state, action, pending] = useActionState<PhoneState, FormData>(saveWhatsapp, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="next" value={next} />
      <Field
        label="Seu nome"
        name="name"
        defaultValue={state.name ?? name}
        autoComplete="name"
        maxLength={80}
        required
        autoFocus={!name}
      />
      <Field
        label="WhatsApp com DDD"
        name="phone"
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        placeholder="11 99999-9999"
        defaultValue={state.phone ?? ""}
        required
        autoFocus={!!name}
      />
      {state.error && <Notice kind="error">{state.error}</Notice>}
      <Button disabled={pending} className="rounded-2xl py-3.5">
        {pending ? "Salvando..." : "Salvar e continuar"}
      </Button>
    </form>
  );
}
