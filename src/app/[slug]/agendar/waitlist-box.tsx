"use client";

import { useActionState, useState, useTransition } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { todayIn } from "@/lib/time";
import { joinWaitlistAction, leaveWaitlistAction, type WaitlistState } from "./actions";

type Props = {
  salonId: string;
  timezone: string;
  serviceId: string;
  serviceName: string;
  professionalId: string;
  professionalName: string;
  manyProfessionals: boolean;
  name: string;
  phone: string;
  onName: (v: string) => void;
  onPhone: (v: string) => void;
  defaultDay?: string | null;
  startOpen?: boolean;
};

function dayText(k: string) {
  return new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${k}T12:00:00Z`),
  );
}

/** "Dia cheio? Me avise se abrir vaga." */
export function WaitlistBox(p: Props) {
  const [open, setOpen] = useState(!!p.startOpen);
  const [state, action, pending] = useActionState<WaitlistState, FormData>(joinWaitlistAction, {});
  const [left, setLeft] = useState(false);
  const [leaving, startLeaving] = useTransition();

  if (state.token && !left) {
    return (
      <div className="flex flex-col gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
        <p className="font-semibold">Pronto! Você está na lista de espera ✅</p>
        <p>
          Se abrir uma vaga de {p.serviceName} em <span className="first-letter:uppercase">{dayText(state.day!)}</span>, a
          gente avisa no seu WhatsApp (e no app, se as notificações estiverem ligadas). Quem agendar primeiro garante o
          horário.
        </p>
        <button
          type="button"
          disabled={leaving}
          onClick={() => startLeaving(async () => {
            await leaveWaitlistAction(state.token!);
            setLeft(true);
          })}
          className="self-start text-sm font-medium underline-offset-2 hover:underline"
        >
          {leaving ? "Saindo…" : "Sair da lista de espera"}
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-2xl border border-dashed border-stone-300 p-3 text-left text-sm dark:border-stone-700"
      >
        <span className="font-semibold">Não achou horário no dia que queria?</span>
        <span className="block text-stone-500">Entre na lista de espera e seja avisado se alguém desmarcar.</span>
      </button>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-3 rounded-2xl border border-stone-200 p-4 dark:border-stone-800">
      <div>
        <p className="font-semibold">Lista de espera</p>
        <p className="text-sm text-stone-500">
          {p.serviceName}. Se alguém desmarcar nesse dia, você recebe o aviso na hora.
        </p>
      </div>
      {left && <Notice>Você saiu da lista. Pode entrar de novo quando quiser.</Notice>}
      <input type="hidden" name="salon_id" value={p.salonId} />
      <input type="hidden" name="service_id" value={p.serviceId} />
      <input type="hidden" name="professional_id" value={p.professionalId} />
      <Field
        label="Dia que você quer"
        name="day"
        type="date"
        required
        min={todayIn(p.timezone)}
        max={todayIn(p.timezone, 60)}
        defaultValue={p.defaultDay ?? ""}
      />
      {p.manyProfessionals && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="any_professional" className="h-4 w-4" />
          Pode ser com qualquer profissional (não só {p.professionalName})
        </label>
      )}
      <Field label="Seu nome" name="name" autoComplete="name" value={p.name} onChange={(e) => p.onName(e.target.value)} required />
      <Field
        label="Seu WhatsApp"
        name="phone"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        placeholder="11 99999-9999"
        value={p.phone}
        onChange={(e) => p.onPhone(e.target.value)}
        required
      />
      {state.error && <Notice kind="error">{state.error}</Notice>}
      <Button disabled={pending}>{pending ? "Entrando…" : "Me avise se abrir vaga"}</Button>
    </form>
  );
}
