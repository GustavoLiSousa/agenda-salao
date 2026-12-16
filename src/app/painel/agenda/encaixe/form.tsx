"use client";

import { useActionState, useEffect, useState } from "react";
import { Button, Field, Notice, Select } from "@/components/ui";
import { ServiceOptions } from "@/components/service-options";
import { orderLikeClient } from "@/lib/service-order";
import { logWalkIn, type WalkInState } from "../actions";
import { ClientPicker, type PickerClient } from "../novo/client-picker";

type Props = {
  day: string;
  today: string;
  professionals: { id: string; name: string }[];
  services: { id: string; name: string; price_cents: number; category?: string | null }[];
  links: { professional_id: string; service_id: string; price_cents: number | null }[];
  initialProfessional: string;
  clients: PickerClient[];
  showMoney: boolean;
};

const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

export function WalkInForm({ day: initialDay, today, professionals, services, links, initialProfessional, clients, showMoney }: Props) {
  const [state, action, pending] = useActionState<WalkInState, FormData>(logWalkIn, {});
  const [pro, setPro] = useState(
    professionals.some((p) => p.id === initialProfessional) ? initialProfessional : professionals[0]?.id ?? "",
  );
  const servicesForPro = orderLikeClient(services).filter((s) => links.some((l) => l.professional_id === pro && l.service_id === s.id));
  const [service, setService] = useState(servicesForPro[0]?.id ?? "");
  const [day, setDay] = useState(initialDay);
  const priceOf = (sid: string) => {
    const l = links.find((x) => x.professional_id === pro && x.service_id === sid);
    return l?.price_cents ?? services.find((s) => s.id === sid)?.price_cents ?? 0;
  };
  const [price, setPrice] = useState(service ? money(priceOf(service)) : "");

  useEffect(() => {
    if (!servicesForPro.some((s) => s.id === service)) setService(servicesForPro[0]?.id ?? "");
  }, [pro, service, servicesForPro]);

  // trocou o serviço ou o profissional: o valor volta para o da tabela
  useEffect(() => {
    if (service) setPrice(money(priceOf(service)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pro, service]);

  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Profissional" name="professional_id" value={pro} onChange={(e) => setPro(e.target.value)}>
          {professionals.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Select label="Serviço" name="service_id" value={service} onChange={(e) => setService(e.target.value)}>
          <ServiceOptions services={servicesForPro} label={(s) => s.name} />
        </Select>
        <Field label="Dia do atendimento" name="day" type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} required />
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
      <ClientPicker clients={clients} />
      <Field label="Observação (opcional)" name="notes" />
      {state.error && <Notice kind="error">{state.error}</Notice>}
      <Button disabled={pending || !service}>{pending ? "Lançando..." : "Lançar encaixe"}</Button>
    </form>
  );
}
