"use client";

import { useActionState, useEffect, useState } from "react";
import { Button, Field, Notice, Select } from "@/components/ui";
import { ServiceOptions } from "@/components/service-options";
import { orderLikeClient } from "@/lib/service-order";
import { TimePicker } from "@/components/time-picker";
import { createClient } from "@/lib/supabase/client";
import { formatTime } from "@/lib/time";
import { bookByStaff, type StaffBookState } from "../actions";
import { ClientPicker, type PickerClient } from "./client-picker";

type Props = {
  tz: string;
  day: string;
  professionals: { id: string; name: string }[];
  services: { id: string; name: string; category?: string | null }[];
  links: { professional_id: string; service_id: string }[];
  initialProfessional: string;
  initialTime?: string;
  initialName?: string;
  initialPhone?: string;
  clients: PickerClient[];
};

export function StaffBookingForm({ tz, day: initialDay, professionals, services, links, initialProfessional, initialTime, initialName, initialPhone, clients }: Props) {
  const [state, action, pending] = useActionState<StaffBookState, FormData>(bookByStaff, {});
  const [pro, setPro] = useState(initialProfessional || professionals[0]?.id || "");
  const servicesForPro = orderLikeClient(services).filter((s) => links.some((l) => l.professional_id === pro && l.service_id === s.id));
  const [service, setService] = useState(servicesForPro[0]?.id ?? "");
  const [day, setDay] = useState(initialDay);
  const [time, setTime] = useState(initialTime ?? "");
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
      <ClientPicker clients={clients} initialName={initialName} initialPhone={initialPhone} />
      <Field label="Observação (opcional)" name="notes" />
      {state.error && <Notice kind="error">{state.error}</Notice>}
      <Button disabled={pending || !service}>{pending ? "Salvando..." : "Agendar"}</Button>
    </form>
  );
}
