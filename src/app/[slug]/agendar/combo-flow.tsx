"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { Button, Notice } from "@/components/ui";
import { Captcha } from "@/components/captcha";
import { ContactFields } from "@/components/contact-fields";
import { PrepNotes } from "@/components/prep-notes";
import { buildComboOptions, MAX_GAP_MIN, slotKey, type ComboOption, type SlotTable } from "@/lib/combo";
import { formatDuration, formatPrice } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { dayKey, formatTime, todayIn, zonedToDate } from "@/lib/time";
import type { Professional, Service } from "@/lib/types";
import { bookComboAction, type BookState } from "./actions";

type Link = { professional_id: string; service_id: string; price_cents: number | null; duration_min: number | null };

const DAYS_AHEAD = 30;
const MAX_SERVICES = 4;
const ANY = "";
const END_TIMES = Array.from({ length: 29 }, (_, i) => {
  const m = 8 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});

function chip(selected: boolean) {
  return `rounded-xl border px-3.5 py-2.5 text-sm transition active:scale-[0.98] ${
    selected
      ? "border-stone-900 bg-stone-900 dark:border-stone-100 text-white dark:bg-stone-100 dark:text-stone-900"
      : "border-stone-200 bg-white hover:border-stone-400 dark:border-stone-700 dark:bg-stone-900"
  }`;
}

function StepTitle({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-3 font-display text-xl font-semibold">
      <span className="flex h-7 w-7 items-center justify-center rounded-full border border-brand-400 font-sans text-xs font-semibold text-brand-700 dark:text-brand-300">{n}</span>
      {children}
    </h2>
  );
}

export function ComboFlow({
  salon,
  services,
  professionals,
  links,
  initialName,
  initialPhone,
  accountPhone,
}: {
  salon: { id: string; slug: string; name: string; timezone: string };
  services: Service[];
  professionals: Professional[];
  links: Link[];
  initialName?: string;
  initialPhone?: string;
  accountPhone?: string;
}) {
  const tz = salon.timezone;
  const [picked, setPicked] = useState<string[]>([]);
  const [proPref, setProPref] = useState<Record<string, string>>({});
  const [endBy, setEndBy] = useState("");
  const [keepOrder, setKeepOrder] = useState(false);
  const [table, setTable] = useState<SlotTable | null>(null);
  const [visits, setVisits] = useState<ComboOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [option, setOption] = useState<ComboOption | null>(null);
  const [name, setName] = useState(initialName ?? "");
  const [phone, setPhone] = useState(initialPhone ?? "");
  const [state, action, pending] = useActionState<BookState, FormData>(bookComboAction, {});

  const prosOf = (serviceId: string) =>
    professionals.filter((p) => links.some((l) => l.professional_id === p.id && l.service_id === serviceId));
  const bookable = services.filter((s) => prosOf(s.id).length > 0);
  const svc = (id: string) => services.find((s) => s.id === id)!;
  const pro = (id: string) => professionals.find((p) => p.id === id);
  const linkOf = (p: string, s: string) => links.find((l) => l.professional_id === p && l.service_id === s);

  const toggle = (id: string) => {
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= MAX_SERVICES ? cur : [...cur, id]));
  };

  const prosFor = (serviceId: string) =>
    proPref[serviceId] ? [proPref[serviceId]] : prosOf(serviceId).map((p) => p.id);

  // Busca os horários livres de cada profissional para cada serviço escolhido
  const pairsKey = picked.map((s) => `${s}:${prosFor(s).join(",")}`).join(";");
  useEffect(() => {
    setTable(null);
    setVisits([]);
    setLoadError(null);
    setDay(null);
    setOption(null);
    if (picked.length < 2) return;
    let cancelled = false;
    const supabase = createClient();
    const pairs = picked.flatMap((s) => prosFor(s).map((p) => ({ s, p })));
    // Profissional que faz tudo: pergunta ao banco onde a visita inteira cabe,
    // um serviço logo depois do outro (mesmo fora da grade de horários dele).
    const allInOne = prosFor(picked[0]).filter((p) => picked.every((s) => prosFor(s).includes(p)));
    Promise.all(
      allInOne.map((p) =>
        supabase
          .rpc("available_visit_slots", { p_professional: p, p_services: picked, p_from: todayIn(tz), p_to: todayIn(tz, DAYS_AHEAD) })
          .then(({ data, error }) => {
            if (error) return [] as ComboOption[]; // banco ainda sem a função: fica só o jeito antigo
            return ((data ?? []) as { starts_at: string }[]).map((r) => {
              let cursor = Date.parse(r.starts_at);
              const items = picked.map((s) => {
                const dur = (linkOf(p, s)?.duration_min ?? svc(s).duration_min) * 60_000;
                const it = { serviceId: s, professionalId: p, start: cursor, end: cursor + dur };
                cursor += dur;
                return it;
              });
              return { items, start: items[0].start, end: cursor, gapMin: 0 };
            });
          }),
      ),
    ).then((lists) => !cancelled && setVisits(lists.flat()));
    Promise.all(
      pairs.map(({ s, p }) =>
        supabase
          .rpc("available_slots", { p_professional: p, p_service: s, p_from: todayIn(tz), p_to: todayIn(tz, DAYS_AHEAD) })
          .then(({ data, error }) => {
            if (error) throw error;
            const l = linkOf(p, s);
            return {
              key: slotKey(p, s),
              starts: ((data ?? []) as { starts_at: string }[]).map((r) => Date.parse(r.starts_at)).sort((a, b) => a - b),
              durMin: l?.duration_min ?? svc(s).duration_min,
            };
          }),
      ),
    )
      .then((rows) => {
        if (cancelled) return;
        setTable(new Map(rows.map((r) => [r.key, { starts: r.starts, durMin: r.durMin }])));
      })
      .catch(() => !cancelled && setLoadError("Não foi possível carregar os horários. Tente de novo."));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairsKey, tz]);


  const byDay = useMemo(() => {
    if (!table || picked.length < 2) return new Map<string, ComboOption[]>();
    return buildComboOptions({
      services: picked,
      prosFor,
      table,
      dayOf: (ms) => dayKey(new Date(ms), tz),
      endBy: endBy ? (d) => zonedToDate(d, endBy, tz).getTime() : null,
      keepOrder,
      extra: visits,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, visits, endBy, keepOrder, pairsKey, tz]);

  useEffect(() => {
    setOption(null);
    if (day && !byDay.has(day)) setDay(null);
  }, [byDay, day]);

  const dayLabel = (k: string) => {
    const date = new Date(`${k}T12:00:00Z`);
    const wd = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" }).format(date).replace(".", "");
    const dm = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(date);
    if (k === todayIn(tz)) return ["Hoje", dm];
    if (k === todayIn(tz, 1)) return ["Amanhã", dm];
    return [wd, dm];
  };

  const totalPrice = option
    ? option.items.reduce((sum, i) => sum + (linkOf(i.professionalId, i.serviceId)?.price_cents ?? svc(i.serviceId).price_cents), 0)
    : 0;

  return (
    <div className="flex flex-col gap-8">
      {/* 1. Serviços */}
      <section className="flex flex-col gap-2">
        <StepTitle n={1}>Serviços</StepTitle>
        <p className="text-sm text-stone-500">
          Escolha de 2 a {MAX_SERVICES} serviços. A gente encaixa um depois do outro, no mesmo dia.
        </p>
        <div className="flex flex-col gap-2">
          {bookable.map((s) => {
            const on = picked.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => toggle(s.id)}
                className={`${chip(on)} flex items-center gap-3 text-left`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border text-xs ${
                    on ? "border-current" : "border-stone-300 dark:border-stone-600"
                  }`}
                >
                  {on ? picked.indexOf(s.id) + 1 : ""}
                </span>
                <span className="flex-1">
                  <span className="font-medium">{s.name}</span>
                  <span className="block text-xs opacity-70">
                    {formatDuration(s.duration_min)}
                    {s.prep_notes ? " · tem orientações de preparo" : ""}
                  </span>
                </span>
                <span className="font-semibold">{formatPrice(s.price_cents)}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Preferências */}
      {picked.length >= 2 && (
        <section className="flex flex-col gap-3">
          <StepTitle n={2}>Profissionais e horário</StepTitle>
          {picked.map((s) => (
            <label key={s} className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{svc(s).name}</span>
              <select
                value={proPref[s] ?? ANY}
                onChange={(e) => setProPref((cur) => ({ ...cur, [s]: e.target.value }))}
                className="rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-base dark:border-stone-700 dark:bg-stone-900"
              >
                <option value={ANY}>Qualquer profissional</option>
                {prosOf(s).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Preciso terminar até</span>
            <select
              value={endBy}
              onChange={(e) => setEndBy(e.target.value)}
              className="rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-base dark:border-stone-700 dark:bg-stone-900"
            >
              <option value="">Sem limite</option>
              {END_TIMES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={keepOrder}
              onChange={(e) => setKeepOrder(e.target.checked)}
              className="h-4 w-4 accent-stone-900"
            />
            Fazer exatamente nesta ordem
          </label>
        </section>
      )}

      {/* 3. Dia e opção */}
      {picked.length >= 2 && (
        <section className="flex flex-col gap-3">
          <StepTitle n={3}>Dia e horário</StepTitle>
          {loadError && <Notice kind="error">{loadError}</Notice>}
          {!table && !loadError && <p className="text-sm text-stone-500">Procurando horários que se encaixam...</p>}
          {table && byDay.size === 0 && (
            <Notice>
              Não achamos um dia em que tudo se encaixe em sequência
              {endBy ? ` terminando até ${endBy}` : ""}. Tente outro horário limite, outro profissional ou menos
              serviços.
            </Notice>
          )}
          {byDay.size > 0 && (
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
              {[...byDay.keys()].map((k) => {
                const [top, bottom] = dayLabel(k);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setDay(k);
                      setOption(null);
                    }}
                    className={`${chip(k === day)} min-w-16 shrink-0 text-center first-letter:uppercase`}
                  >
                    <span className="block text-xs">{top}</span>
                    <span className="block font-semibold">{bottom}</span>
                  </button>
                );
              })}
            </div>
          )}
          {day && (
            <div className="flex flex-col gap-2">
              {(byDay.get(day) ?? []).map((o) => (
                <button
                  key={o.start}
                  type="button"
                  onClick={() => setOption(o)}
                  className={`${chip(option?.start === o.start)} text-left`}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">
                      {formatTime(new Date(o.start), tz)} – {formatTime(new Date(o.end), tz)}
                    </span>
                    {o.gapMin > 0 && <span className="text-xs opacity-70">{o.gapMin} min de espera</span>}
                  </span>
                  {o.items.map((i) => (
                    <span key={i.serviceId} className="block text-xs opacity-80">
                      {formatTime(new Date(i.start), tz)} {svc(i.serviceId).name} com {pro(i.professionalId)?.name}
                    </span>
                  ))}
                </button>
              ))}
            </div>
          )}
          {byDay.size > 0 && (
            <p className="text-xs text-stone-400">Mostramos só sequências com até {MAX_GAP_MIN} min de espera entre um serviço e outro.</p>
          )}
        </section>
      )}

      {/* 4. Confirmar */}
      {option && (
        <section className="flex flex-col gap-3">
          <StepTitle n={4}>Confirmar</StepTitle>
          <div className="rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm dark:border-brand-900 dark:bg-brand-950">
            <p className="first-letter:uppercase">
              {new Intl.DateTimeFormat("pt-BR", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(
                new Date(option.start),
              )}
            </p>
            <ul className="mt-1 flex flex-col gap-0.5">
              {option.items.map((i) => (
                <li key={i.serviceId}>
                  <span className="font-medium">{formatTime(new Date(i.start), tz)}</span> {svc(i.serviceId).name} com{" "}
                  {pro(i.professionalId)?.name}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-stone-600 dark:text-stone-400">
              Termina às {formatTime(new Date(option.end), tz)} · {formatPrice(totalPrice)}
            </p>
          </div>
          <form
            action={action}
            className="flex flex-col gap-3"
          >
            <input type="hidden" name="slug" value={salon.slug} />
            <input
              type="hidden"
              name="items"
              value={JSON.stringify(
                option.items.map((i) => ({
                  professional_id: i.professionalId,
                  service_id: i.serviceId,
                  starts_at: new Date(i.start).toISOString(),
                })),
              )}
            />
            <PrepNotes items={option.items.map((i) => svc(i.serviceId))} confirmName="prep_ok" />
            <ContactFields name={name} setName={setName} phone={phone} setPhone={setPhone} accountPhone={accountPhone} />
            <Captcha resetKey={state} />
            {state.error && <Notice kind="error">{state.error}</Notice>}
            <Button disabled={pending} className="rounded-2xl py-4 text-base">
              {pending ? "Confirmando..." : `Confirmar ${option.items.length} serviços`}
            </Button>
          </form>
        </section>
      )}
    </div>
  );
}
