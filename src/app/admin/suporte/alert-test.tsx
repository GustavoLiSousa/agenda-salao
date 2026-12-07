"use client";

import { useActionState } from "react";
import { Button, Card } from "@/components/ui";
import { testAlerts, type AlertTestState } from "./alert-actions";

/** Testa na hora o e-mail, o relatório diário e o WhatsApp de alerta, mostrando o que deu certo. */
export function AlertTest() {
  const [state, submit, pending] = useActionState<AlertTestState>(testAlerts, {});
  return (
    <Card className="flex flex-col gap-3">
      <div>
        <h2 className="font-semibold">Testar alertas</h2>
        <p className="text-sm text-stone-500">
          Manda agora um e-mail de teste, o relatório do dia e um WhatsApp de teste para os contatos cadastrados na Vercel.
        </p>
      </div>
      <form action={submit}>
        <Button disabled={pending}>{pending ? "Enviando..." : "Mandar teste agora"}</Button>
      </form>
      {state.lines && (
        <ul className="flex flex-col gap-1.5 text-sm">
          {state.lines.map((l) => (
            <li key={l.label}>
              <span className={l.ok ? "text-emerald-600" : "text-red-600"}>{l.ok ? "✓" : "✗"}</span>{" "}
              <b>{l.label}:</b> {l.detail}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
