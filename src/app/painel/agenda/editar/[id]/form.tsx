"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { Button, Field, Notice, Select } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { formatTime } from "@/lib/time";
import { updateAppointment, type EditAppointmentState } from "../../actions";

type Props = {
  id: string;
  tz: string;
  returnTo: string;
  professionals: { id: string; name: string }[];
  services: { id: string; name: string }[];
  links: { professional_id: string; service_id: string }[];
  initial: { professional: string; service: string; day: string; time: string; notes: string };
};

export function EditAppointmentForm({ id, tz, returnTo, professionals, services, links, initial }: Props) {
  const [state, action, pending] = useActionState<EditAppointmentState, FormData>(updateAppointment, {});
  const [pro, setPro] = useState(initial.professional);
  // serviços que o profissional faz (e o serviço atual, mesmo que não esteja mais ligado a ele)
  const servicesForPro = services.filter(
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
          {servicesForPro.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Field label="Dia" name="day" type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
        <Field label="Horário" name="time" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
      </div>
      <div className="text-sm">
        <p className="mb-1 text-stone-500">Horários livres neste dia (toque para escolher):</p>
        {free === null ? (
          <p className="text-stone-400">Carregando...</p>
        ) : free.length === 0 ? (
          <p className="text-stone-400">Nenhum livre pelas regras da agenda. Você ainda pode encaixar digitando o horário.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {free.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTime(t)}
                className={`rounded-lg border px-2 py-1 text-xs ${t === time ? "border-stone-900 bg-stone-900 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900" : "border-stone-300 dark:border-stone-700"}`}
              >
                {t}
              </button>
            ))}
          </div>
        )}
      </div>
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
