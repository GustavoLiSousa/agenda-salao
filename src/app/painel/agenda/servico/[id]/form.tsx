"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { Button, Field, Notice, Select } from "@/components/ui";
import { ServiceOptions } from "@/components/service-options";
import { addServiceToAppointment, type AddServiceState } from "../../actions";

type Props = {
  id: string;
  tz: string;
  returnTo: string;
  services: { id: string; name: string; price_cents: number; duration_min: number; category?: string | null }[];
  showMoney: boolean;
  /** onde o atendimento termina hoje (minutos desde 1970) */
  endsAtMin: number;
  endsLabel: string;
  nextStartMin: number | null;
  nextLabel: string | null;
};

const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const hhmm = (min: number, tz: string) =>
  new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: tz }).format(new Date(min * 60_000));

export function AddServiceForm({ id, tz, returnTo, services, showMoney, endsAtMin, endsLabel, nextStartMin, nextLabel }: Props) {
  const [state, action, pending] = useActionState<AddServiceState, FormData>(addServiceToAppointment, {});
  const [service, setService] = useState(services[0]?.id ?? "");
  const [modo, setModo] = useState<"dentro" | "estender">("dentro");
  const svc = services.find((s) => s.id === service);
  const [price, setPrice] = useState(svc ? money(svc.price_cents) : "");

  useEffect(() => {
    if (svc) setPrice(money(svc.price_cents));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service]);

  const newEnd = endsAtMin + (svc?.duration_min ?? 0);
  const bumps = nextStartMin !== null && newEnd > nextStartMin;

  if (!services.length)
    return <p className="text-sm text-stone-500">Este profissional não tem serviços na lista. Ligue os serviços dele em Equipe.</p>;

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="return_to" value={returnTo} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Serviço a acrescentar" name="service_id" value={service} onChange={(e) => setService(e.target.value)}>
          <ServiceOptions services={services} label={(s) => `${s.name} · ${s.duration_min} min`} />
        </Select>
        {showMoney && (
          <Field
            label="Valor cobrado (R$)"
            name="price"
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="0,00"
          />
        )}
      </div>

      <fieldset className="flex flex-col gap-2 text-sm">
        <legend className="mb-1 font-medium">E o horário?</legend>
        <label className="flex items-start gap-2 rounded-xl border border-stone-200 p-3 dark:border-stone-800">
          <input type="radio" name="modo" value="dentro" checked={modo === "dentro"} onChange={() => setModo("dentro")} />
          <span>
            <b>Fazer dentro do mesmo horário</b>
            <span className="block text-xs text-stone-500">A agenda não muda: continua terminando às {endsLabel}.</span>
          </span>
        </label>
        <label className="flex items-start gap-2 rounded-xl border border-stone-200 p-3 dark:border-stone-800">
          <input type="radio" name="modo" value="estender" checked={modo === "estender"} onChange={() => setModo("estender")} />
          <span>
            <b>Estender o horário</b>
            <span className="block text-xs text-stone-500">
              + {svc?.duration_min ?? 0} min: passa a terminar às {hhmm(newEnd, tz)}.
            </span>
          </span>
        </label>
      </fieldset>

      {modo === "estender" && bumps && (
        <Notice kind="error">
          Estendendo, encosta no próximo horário ({nextLabel}). Escolha “dentro do mesmo horário” ou mude o próximo
          cliente antes.
        </Notice>
      )}
      {state.error && <Notice kind="error">{state.error}</Notice>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button disabled={pending || !service || (modo === "estender" && bumps)} className="sm:flex-1">
          {pending ? "Salvando..." : "Acrescentar serviço"}
        </Button>
        <Link href={returnTo} className="rounded-xl px-4 py-2.5 text-center text-sm font-medium text-stone-500">
          Cancelar
        </Link>
      </div>
      <p className="text-xs text-stone-500">
        O serviço entra no valor do atendimento, no faturamento e na comissão, e fica registrado no Histórico do salão.
      </p>
    </form>
  );
}
