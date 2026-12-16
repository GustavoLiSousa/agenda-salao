"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { Button, Field, Notice, Select } from "@/components/ui";
import { ServiceOptions } from "@/components/service-options";
import { orderLikeClient } from "@/lib/service-order";
import { TimePicker } from "@/components/time-picker";
import { createClient } from "@/lib/supabase/client";
import { formatTime } from "@/lib/time";
import { updateAppointment, type EditAppointmentState } from "../../actions";

type Props = {
  id: string;
  tz: string;
  returnTo: string;
  professionals: { id: string; name: string }[];
  services: { id: string; name: string; category?: string | null }[];
  links: { professional_id: string; service_id: string }[];
  initial: { professional: string; service: string; day: string; time: string; notes: string };
};

export function EditAppointmentForm({ id, tz, returnTo, professionals, services, links, initial }: Props) {
  const [state, action, pending] = useActionState<EditAppointmentState, FormData>(updateAppointment, {});
  const [pro, setPro] = useState(initial.professional);
  // serviços que o profissional faz (e o serviço atual, mesmo que não esteja mais ligado a ele)
  const servicesForPro = orderLikeClient(services).filter(
    (s) =>
      links.some((l) => l.professional_id === pro && l.service_id === s.id) ||
      (pro === initial.professional && s.id === initial.service),
  );
  const [service, setService] = useState(initial.service);
  const [day, setDay] = useState(initial.day);
  const [time, setTime] = useState(initial.time);
  const [free, setFree] = useState<string[] | null>(null);

  useEffect(() => {
    if (!servicesForPro.some((s) => s.id === service)) setService(servicesForPro[0]?.id ?? "");
  }, [pro, service, servicesForPro]);

  useEffect(() => {
    setFree(null);
    if (!pro || !service || !day) return;
    let cancelled = false;
    createClient()
      .rpc("available_slots", { p_professional: pro, p_service: service, p_from: day, p_to: day })
      .then(({ data }) => {
        if (!cancelled) setFree(((data ?? []) as { starts_at: string }[]).map((r) => formatTime(r.starts_at, tz)));
      });
    return () => {
      cancelled = true;
    };
  }, [pro, service, day, tz]);

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="return_to" value={returnTo} />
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
        <Field label="Dia" name="day" type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
      </div>
      <TimePicker name="time" label="Horário" value={time} onChange={setTime} free={free} />
      <Field label="Observação (opcional)" name="notes" defaultValue={initial.notes} />
      {state.error && <Notice kind="error">{state.error}</Notice>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button disabled={pending || !service} className="sm:flex-1">
          {pending ? "Salvando..." : "Salvar alterações"}
        </Button>
        <Link href={returnTo} className="rounded-xl px-4 py-2.5 text-center text-sm font-medium text-stone-500">
          Cancelar
        </Link>
      </div>
      <p className="text-xs text-stone-500">
        Mudando o serviço ou o profissional, a duração e o preço seguem a tabela. Para trocar o cliente, desmarque e faça um
        novo agendamento.
      </p>
    </form>
  );
}
