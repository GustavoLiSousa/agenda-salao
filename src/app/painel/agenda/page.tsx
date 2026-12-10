import Link from "next/link";
import { cookies, headers } from "next/headers";
import { CopyButton } from "@/components/copy-button";
import { DayNav } from "@/components/day-nav";
import { DayStrip } from "@/components/day-strip";
import { DayExpander } from "@/components/day-expander";
import { RememberView } from "@/components/remember-view";
import { Avatar, Notice } from "@/components/ui";
import { formatPrice, whatsappLink } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireSalon } from "@/lib/session";
import { addDays, dayKey, formatTime, isValidDay, shortDay, todayIn, weekdayOf, zonedToDate } from "@/lib/time";
import type { AppointmentStatus } from "@/lib/types";
import { buildTimeline, fromMin, minutesInDay, toMin, type Busy, type Segment } from "@/lib/timeline";
import { PREFS_COLUMNS, PrefsBadges, type ClientPrefs } from "@/lib/preferences";
import { removeFreeSlot, restoreBlock, setStatus } from "./actions";

export const metadata = { title: "Agenda | Agenda Inteligente" };

type Row = {
  id: string;
  manage_token: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  price_cents: number;
  notes: string | null;
  source: string;
  professional_id: string;
  client_id: string | null;
  /** Carteira de preferências do cliente (bebida, conversa, ar, alergias). */
  prefs?: ClientPrefs | null;
  client: { name: string | null; phone: string } | null;
  service: { name: string } | null;
  professional: { name: string } | null;
};

const STATUS: Record<AppointmentStatus, { label: string; bar: string; pill: string }> = {
  confirmed: {
    label: "Confirmado",
    bar: "bg-brand-400",
    pill: "bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-200",
  },
  completed: {
    label: "Atendido",
    bar: "bg-emerald-500",
    pill: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  },
  no_show: {
    label: "Faltou",
    bar: "bg-amber-500",
    pill: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  },
  cancelled: {
    label: "Desmarcado",
    bar: "bg-stone-300 dark:bg-stone-700",
    pill: "bg-stone-200 text-stone-600 dark:bg-stone-800 dark:text-stone-400",
  },
};

const SELECT =
  "id, manage_token, starts_at, ends_at, status, price_cents, notes, source, professional_id, client_id, client:clients(name, phone), service:services(name), professional:professionals(name)";
const NONE = "00000000-0000-0000-0000-000000000000";
type BlockRef = { id: string; reason: string | null };

type Ref = Row | BlockRef;
/** Item da linha do tempo: um horário, um bloqueio ou um trecho de vagas livres seguidas. */
type Item =
  | { kind: "appt"; start: number; end: number; r: Row }
  | { kind: "block"; start: number; end: number; b: BlockRef }
  | { kind: "free"; start: number; end: number; slots: { start: number; end: number }[] };

export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; data?: string; prof?: string; ver?: string; erro?: string; ok?: string }>;
}) {
  const q = await searchParams;
  const { supabase, membership } = await requireSalon();
  const salon = membership.salon;
  const tz = salon.timezone;
  const today = todayIn(tz);
  const day = isValidDay(q.data) ? q.data : today;
  const view: "dia" | "semana" | "mes" = q.view === "mes" || q.view === "semana" ? q.view : "dia";
  const month = view === "mes";
  const week = view === "semana";
  // Funcionário sem permissão vê só a própria agenda e não vê valores.
  const onlyMine = !can(membership, "agenda_equipe");
  const showMoney = can(membership, "faturamento");
  const myPro = membership.professional_id;
  // Filtro das vagas do dia: todas, só as livres ou só as ocupadas
  const ver: "todas" | "livres" | "ocupadas" = q.ver === "livres" || q.ver === "ocupadas" ? q.ver : "todas";

  const { data: pros } = await supabase
    .from("professionals")
    .select("id, name, photo_url, slot_step_min")
    .eq("salon_id", salon.id)
    .eq("active", true)
    .order("sort_order")
    .order("name")
    .returns<{ id: string; name: string; photo_url: string | null; slot_step_min: number | null }[]>();
  const proList = pros ?? [];
  // De quem ver: a escolha vale também para o Início (mesmo cookie)
  const wanted = q.prof ?? (await cookies()).get("painel_ver")?.value ?? "todos";
  const prof = onlyMine ? (myPro ?? NONE) : proList.some((p) => p.id === wanted) ? wanted : "";
  const mine = prof ? { professional_id: prof } : {};
  const isMe = onlyMine || (!!myPro && prof === myPro);

  const href = (p: Partial<{ data: string; prof: string; view: "dia" | "semana" | "mes"; ver: string }>) => {
    const s = new URLSearchParams({ data: p.data ?? day });
    if (!onlyMine) s.set("prof", (p.prof ?? prof) || "todos");
    const v = p.view ?? view;
    if (v !== "dia") s.set("view", v);
    const f = p.ver ?? ver;
    if (f !== "todas") s.set("ver", f);
    return `/painel/agenda?${s}`;
  };
  const returnTo = href({});

  // Semana: de segunda a domingo do dia escolhido; a faixa de dias mostra 2 semanas
  const stripStart = addDays(day, -((weekdayOf(day) + 6) % 7));
  const monthFrom = `${day.slice(0, 7)}-01`;
  const monthTo = (() => {
    const d = new Date(`${monthFrom}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 1);
    return d.toISOString().slice(0, 10);
  })();
  const countFrom = month ? monthFrom : stripStart;
  const countTo = month ? monthTo : addDays(stripStart, 14);
  const at = (d: string) => zonedToDate(d, "00:00", tz).toISOString();

  const [{ data: rows }, { data: countRows }, { data: freed }] = await Promise.all([
    supabase
      .from("appointments")
      .select(SELECT)
      .eq("salon_id", salon.id)
      .gte("starts_at", at(day))
      .lt("starts_at", at(addDays(day, 1)))
      .match(mine)
      .order("starts_at")
      .returns<Row[]>(),
    supabase
      .from("appointments")
      .select("starts_at, professional_id")
      .eq("salon_id", salon.id)
      .neq("status", "cancelled")
      .gte("starts_at", at(countFrom))
      .lt("starts_at", at(countTo))
      .match(mine)
      .returns<{ starts_at: string; professional_id: string }[]>(),
    supabase
      .from("appointments")
      .select(SELECT)
      .eq("salon_id", salon.id)
      .eq("status", "cancelled")
      .match(mine)
      .gt("starts_at", new Date().toISOString())
      .gt("cancelled_at", new Date(Date.now() - 72 * 3_600_000).toISOString())
      .order("starts_at")
      .limit(10)
      .returns<Row[]>(),
  ]);

  // quem confirmou presença pelo lembrete (coluna nova: se o SQL não rodou, só não mostra)
  const confirmedIds = new Set<string>();
  const ids = (rows ?? []).filter((r) => r.status === "confirmed").map((r) => r.id);
  if (ids.length && view === "dia") {
    const { data: conf } = await supabase
      .from("appointments")
      .select("id")
      .in("id", ids)
      .not("client_confirmed_at", "is", null)
      .returns<{ id: string }[]>();
    for (const c of conf ?? []) confirmedIds.add(c.id);
  }

  const counts: Record<string, number> = {};
  const proDayCount: Record<string, number> = {};
  for (const r of countRows ?? []) {
    const k = dayKey(r.starts_at, tz);
    counts[k] = (counts[k] ?? 0) + 1;
    proDayCount[`${r.professional_id}|${k}`] = (proDayCount[`${r.professional_id}|${k}`] ?? 0) + 1;
  }

  const shownPros = proList.filter((p) => !prof || p.id === prof);
  const proIds = shownPros.map((p) => p.id);
  const [{ data: hours }, { data: blocks }] =
    !month && proIds.length
      ? await Promise.all([
          week
            ? supabase
                .from("working_hours")
                .select("professional_id, weekday, start_time, end_time")
                .in("professional_id", proIds)
                .returns<{ professional_id: string; weekday: number; start_time: string; end_time: string }[]>()
            : supabase
                .from("working_hours")
                .select("professional_id, weekday, start_time, end_time")
                .in("professional_id", proIds)
                .eq("weekday", weekdayOf(day))
                .returns<{ professional_id: string; weekday: number; start_time: string; end_time: string }[]>(),
          week
            ? Promise.resolve({ data: [] })
            : supabase
                .from("time_blocks")
                .select("id, professional_id, starts_at, ends_at, reason")
                .in("professional_id", proIds)
                .lt("starts_at", at(addDays(day, 1)))
                .gt("ends_at", at(day))
                .returns<
                  { id: string; professional_id: string; starts_at: string; ends_at: string; reason: string | null }[]
                >(),
        ])
      : [{ data: [] }, { data: [] }];

  const list = rows ?? [];
  // Preferências dos clientes do dia (se a coluna ainda não existir no banco, só não mostra)
  const clientIds = [...new Set(list.map((r) => r.client_id).filter((x): x is string => !!x))];
  if (clientIds.length && view === "dia") {
    const { data: prefRows } = await supabase
      .from("clients")
      .select(`id, ${PREFS_COLUMNS}`)
      .in("id", clientIds)
      .returns<(ClientPrefs & { id: string })[]>();
    const byId = new Map((prefRows ?? []).map((p) => [p.id, p]));
    for (const r of list) r.prefs = r.client_id ? byId.get(r.client_id) ?? null : null;
  }
  const active = list.filter((r) => r.status !== "cancelled");
  const cancelledToday = list.filter((r) => r.status === "cancelled");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const salonUrl = `${proto}://${host}/${salon.slug}`;
  const nowMin = day === today ? minutesInDay(new Date().toISOString(), day, tz) : day < today ? 24 * 60 : 0;

  const monthTitle = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${monthFrom}T12:00:00Z`),
  );
  const shiftMonth = (dir: 1 | -1) => {
    const d = new Date(`${monthFrom}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + dir);
    return d.toISOString().slice(0, 10);
  };
  const rowProps = { tz, returnTo, salonName: salon.name, salonUrl, showMoney, confirmedIds };

  // O dia de cada profissional: horários, bloqueios e vagas livres (vagas seguidas viram um trecho só)
  const proDays = shownPros.map((p) => {
    const periods = (hours ?? [])
      .filter((x) => x.professional_id === p.id)
      .map((x) => ({ start: toMin(x.start_time), end: toMin(x.end_time) }));
    const busy: Busy<Ref>[] = [
      ...list
        .filter((r) => r.professional_id === p.id && r.status !== "cancelled")
        .map((r) => ({
          kind: "appt" as const,
          start: minutesInDay(r.starts_at, day, tz),
          end: minutesInDay(r.ends_at, day, tz),
          ref: r,
        })),
      ...(blocks ?? [])
        .filter((b) => b.professional_id === p.id)
        .map((b) => ({
          kind: "block" as const,
          start: minutesInDay(b.starts_at, day, tz),
          end: minutesInDay(b.ends_at, day, tz),
          ref: { id: b.id, reason: b.reason },
        })),
    ];
    // Cada vaga livre no intervalo do profissional (padrão 30 min)
    const step = p.slot_step_min && p.slot_step_min >= 5 ? p.slot_step_min : 30;
    const items: Item[] = [];
    for (const s of buildTimeline(periods, busy) as Segment<Ref>[]) {
      if (s.kind === "appt") items.push({ kind: "appt", start: s.start, end: s.end, r: s.ref as Row });
      else if (s.kind === "block") items.push({ kind: "block", start: s.start, end: s.end, b: s.ref as BlockRef });
      else
        for (let t = s.start; t < s.end; t += step) {
          const slot = { start: t, end: Math.min(t + step, s.end) };
          if (t < nowMin || slot.end - slot.start < 10) continue;
          const last = items[items.length - 1];
          if (last?.kind === "free" && last.end === slot.start) {
            last.slots.push(slot);
            last.end = slot.end;
          } else items.push({ kind: "free", start: slot.start, end: slot.end, slots: [slot] });
        }
    }
    const freeCount = items.reduce((n, i) => n + (i.kind === "free" ? i.slots.length : 0), 0);
    const count = busy.filter((b) => b.kind === "appt").length;
    // barrinha do dia: atendido (verde), marcado (rosa) e o resto do expediente
    const total = periods.reduce((n, x) => n + Math.max(0, x.end - x.start), 0);
    let doneMin = 0;
    let bookedMin = 0;
    for (const b of busy) {
      if (b.kind !== "appt") continue;
      const r = b.ref as Row;
      const len = Math.max(0, b.end - b.start);
      if (r.status === "completed" || (r.status === "confirmed" && b.end <= nowMin)) doneMin += len;
      else if (r.status === "confirmed") bookedMin += len;
    }
    return {
      p,
      periods,
      items,
      freeCount,
      count,
      worked: periods.map((x) => `${fromMin(x.start)}–${fromMin(x.end)}`).join(" e "),
      bar: total ? { done: Math.min(100, (doneMin / total) * 100), booked: Math.min(100, (bookedMin / total) * 100) } : null,
      // dono, ou o próprio profissional: pode tirar horários livres e desfazer bloqueios
      canEditDay: membership.role === "owner" || membership.professional_id === p.id,
    };
  });
  const totalFree = proDays.reduce((n, d) => n + d.freeCount, 0);
  const expected = active.filter((r) => r.status !== "no_show").reduce((s, r) => s + r.price_cents, 0);
  const filterItem = (i: Item) => (ver === "todas" ? true : ver === "livres" ? i.kind === "free" : i.kind !== "free");

  const renderItem = (i: Item, d: (typeof proDays)[number]) => {
    if (i.kind === "appt") return <AppointmentRow key={i.r.id} r={i.r} {...rowProps} />;
    if (i.kind === "block")
      return (
        <li
          key={`b${i.start}`}
          className="flex items-center gap-3 rounded-xl bg-stone-100 px-3 py-2 text-sm text-stone-500 dark:bg-stone-900"
        >
          <span className="w-12 font-mono tabular-nums">{fromMin(i.start)}</span>
          <span className="flex-1">
            {i.b.reason === "Horário removido da agenda" ? "Removido" : "Bloqueado"} até {fromMin(Math.min(i.end, 1439))}
            {i.b.reason && i.b.reason !== "Horário removido da agenda" ? ` · ${i.b.reason}` : ""}
          </span>
          {d.canEditDay && (
            <form action={restoreBlock}>
              <input type="hidden" name="block_id" value={i.b.id} />
              <input type="hidden" name="return_to" value={returnTo} />
              <button className="rounded-lg px-2 py-1 text-xs font-semibold text-brand-700 hover:bg-white dark:text-brand-300 dark:hover:bg-stone-800">
                ↺ Desfazer
              </button>
            </form>
          )}
        </li>
      );
    const slotRow = (s: { start: number; end: number }) => (
      <li key={`f${s.start}`} className="flex items-stretch gap-1.5">
        <Link
          href={`/painel/agenda/novo?data=${day}&prof=${d.p.id}&hora=${fromMin(s.start)}`}
          className="flex flex-1 items-center gap-3 rounded-xl border border-dashed border-emerald-300 bg-emerald-50/60 px-3 py-2 text-sm text-emerald-900 transition hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
        >
          <span className="w-12 font-mono tabular-nums">{fromMin(s.start)}</span>
          <span className="flex-1">Livre</span>
          <span className="font-semibold text-emerald-700 dark:text-emerald-300">+ Agendar</span>
        </Link>
        {d.canEditDay && (
          <form action={removeFreeSlot} className="flex">
            <input type="hidden" name="professional_id" value={d.p.id} />
            <input type="hidden" name="day" value={day} />
            <input type="hidden" name="start" value={fromMin(s.start)} />
            <input type="hidden" name="end" value={fromMin(s.end)} />
            <input type="hidden" name="return_to" value={returnTo} />
            <button
              title="Tirar este horário da agenda (dá para desfazer)"
              aria-label={`Remover horário livre das ${fromMin(s.start)}`}
              className="rounded-xl border border-dashed border-stone-300 px-3 text-sm text-stone-400 transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-stone-700 dark:hover:border-red-900 dark:hover:bg-red-950/40"
            >
              ✕
            </button>
          </form>
        )}
      </li>
    );
    if (i.slots.length === 1) return slotRow(i.slots[0]);
    return (
      <li key={`g${i.start}`}>
        <details className="group" open={ver === "livres"}>
          <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl border border-dashed border-emerald-300 bg-emerald-50/60 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200 [&::-webkit-details-marker]:hidden">
            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" aria-hidden />
            <span className="min-w-0 flex-1 truncate">
              Livre {fromMin(i.start)} – {fromMin(i.end)} · {i.slots.length} vagas
            </span>
            <span className="shrink-0 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <span className="group-open:hidden">Abrir ▾</span>
              <span className="hidden group-open:inline">Fechar ▴</span>
            </span>
          </summary>
          <ol className="mt-1.5 flex flex-col gap-1.5 pl-3">{i.slots.map(slotRow)}</ol>
        </details>
      </li>
    );
  };

  // Semana: dias com expediente ou horário de alguém (o domingo sem ninguém some)
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(stripStart, i)).filter(
    (d) =>
      (hours ?? []).some((x) => x.weekday === weekdayOf(d)) || shownPros.some((p) => proDayCount[`${p.id}|${d}`]),
  );
  const weekMax = Math.max(1, ...weekDays.flatMap((d) => shownPros.map((p) => proDayCount[`${p.id}|${d}`] ?? 0)));
  const weekTitle = (() => {
    const end = addDays(stripStart, 6);
    const f = (d: string, m: boolean) =>
      new Intl.DateTimeFormat("pt-BR", { day: "numeric", ...(m ? { month: "long" } : {}), timeZone: "UTC" }).format(
        new Date(`${d}T12:00:00Z`),
      );
    return `Semana de ${f(stripStart, stripStart.slice(5, 7) !== end.slice(5, 7))} a ${f(end, true)}`;
  })();
  const avisos = (
    <>
      {/* Desmarcados neste dia */}
      {view === "dia" && cancelledToday.length > 0 && ver !== "livres" && (
        <details className="group rounded-2xl border border-stone-200 bg-white px-4 py-3 dark:border-stone-800 dark:bg-stone-900">
          <summary className="flex cursor-pointer list-none items-center justify-between text-sm [&::-webkit-details-marker]:hidden">
            <span>
              <b className="text-brand-700 dark:text-brand-300">{cancelledToday.length}</b> desmarcado
              {cancelledToday.length === 1 ? "" : "s"} neste dia
            </span>
            <span className="text-stone-400 transition group-open:rotate-180" aria-hidden>
              ▾
            </span>
          </summary>
          <ol className="mt-3 flex flex-col gap-1.5">
            {cancelledToday.map((r) => (
              <AppointmentRow key={r.id} r={r} {...rowProps} showPro={!prof} />
            ))}
          </ol>
        </details>
      )}
      {/* Vagas que clientes liberaram */}
      {(freed ?? []).length > 0 && (
        <details className="group rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900 dark:bg-amber-950">
          <summary className="flex cursor-pointer list-none items-center justify-between text-sm text-amber-900 dark:text-amber-200 [&::-webkit-details-marker]:hidden">
            <span>
              <b>{(freed ?? []).length}</b> vaga(s) liberada(s) por clientes. Toque para divulgar
            </span>
            <span className="transition group-open:rotate-180" aria-hidden>
              ▾
            </span>
          </summary>
          <ul className="mt-3 flex flex-col gap-2">
            {(freed ?? []).map((f) => {
              const text = `Vagou um horário! ${shortDay(dayKey(f.starts_at, tz))} às ${formatTime(f.starts_at, tz)} com ${f.professional?.name}. Agende pelo link: ${salonUrl}/agendar`;
              return (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    <b>
                      {shortDay(dayKey(f.starts_at, tz))} {formatTime(f.starts_at, tz)}
                    </b>{" "}
                    · {f.professional?.name} · {f.service?.name}
                  </span>
                  <CopyButton text={text} label="Copiar aviso" />
                </li>
              );
            })}
          </ul>
        </details>
      )}

    </>
  );

  const WD = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      {!onlyMine && <RememberView value={prof || "todos"} />}
      {/* Topo: título e ações principais */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="font-display text-3xl font-semibold">Agenda</h1>
        <div className="flex gap-2">
          <Link
            href="/painel/ausencias"
            className="rounded-xl border border-stone-300 px-3 py-2 text-sm font-medium dark:border-stone-700"
          >
            Ausências
          </Link>
          <Link
            href={`/painel/agenda/novo?data=${day}${prof && !onlyMine ? `&prof=${prof}` : ""}`}
            className="rounded-xl bg-stone-900 px-3.5 py-2 text-sm font-semibold text-white dark:bg-brand-300 dark:text-stone-950"
          >
            + Agendar
          </Link>
        </div>
      </div>

      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {q.ok && (
        <Notice>
          {q.ok === "removido"
            ? "Horário removido. Para voltar, toque em ↺ Desfazer na linha dele."
            : q.ok === "liberado"
              ? "Horário liberado de novo."
              : "Horário agendado."}
        </Notice>
      )}

      {/* De quem ver: salão todo, eu ou um profissional */}
      {!onlyMine && proList.length > 1 && (
        <nav aria-label="De quem ver" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 text-sm [scrollbar-width:none]">
          {[
            { id: "", label: "Salão todo", p: null },
            ...(myPro && proList.some((p) => p.id === myPro)
              ? [{ id: myPro, label: "Eu", p: proList.find((p) => p.id === myPro)! }]
              : []),
            ...proList.filter((p) => p.id !== myPro).map((p) => ({ id: p.id, label: p.name.split(" ")[0], p })),
          ].map((o) => {
            const on = o.id === prof;
            return (
              <Link
                key={o.id || "todos"}
                href={href({ prof: o.id || "todos" })}
                replace
                scroll={false}
                aria-current={on ? "true" : undefined}
                className={`flex shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-3.5 transition ${
                  on
                    ? "border-stone-900 bg-stone-900 text-white dark:border-brand-300 dark:bg-brand-300 dark:text-stone-950"
                    : "border-stone-200 bg-white hover:border-stone-400 dark:border-stone-800 dark:bg-stone-900"
                }`}
              >
                {o.p ? (
                  <Avatar name={o.p.name} src={o.p.photo_url} size={26} />
                ) : (
                  <span
                    className={`flex h-[26px] w-[26px] items-center justify-center rounded-full text-xs ${on ? "bg-fuchsia-600 text-white" : "bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-200"}`}
                  >
                    ★
                  </span>
                )}
                {o.label}
              </Link>
            );
          })}
        </nav>
      )}

      {/* Dia, semana ou mês */}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-stone-200/70 p-1 text-center text-sm dark:bg-stone-800">
        {(["dia", "semana", "mes"] as const).map((v) => (
          <Link
            key={v}
            href={href({ view: v })}
            replace
            scroll={false}
            className={`rounded-lg py-1.5 transition ${
              v === view
                ? "bg-white font-semibold shadow-sm dark:bg-stone-950"
                : "text-stone-600 dark:text-stone-400"
            }`}
          >
            {v === "dia" ? "Dia" : v === "semana" ? "Semana" : "Mês"}
          </Link>
        ))}
      </div>

      {month ? (
        /* Mês: calendário para escolher o dia */
        <section className="rounded-2xl border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900">
          <div className="mb-2 flex items-center justify-between">
            <Link
              href={href({ data: shiftMonth(-1) })}
              className="rounded-lg px-3 py-1 text-xl"
              aria-label="Mês anterior"
            >
              ‹
            </Link>
            <p className="font-semibold first-letter:uppercase">{monthTitle}</p>
            <Link
              href={href({ data: shiftMonth(1) })}
              className="rounded-lg px-3 py-1 text-xl"
              aria-label="Próximo mês"
            >
              ›
            </Link>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs">
            {["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map((w) => (
              <span key={w} className="py-1 text-stone-500">
                {w}
              </span>
            ))}
            {Array.from({ length: (weekdayOf(monthFrom) + 6) % 7 }, (_, i) => (
              <span key={`e${i}`} />
            ))}
            {Array.from({ length: Math.round((Date.parse(monthTo) - Date.parse(monthFrom)) / 86_400_000) }, (_, i) =>
              addDays(monthFrom, i),
            ).map((d) => {
              const n = counts[d] ?? 0;
              return (
                <Link
                  key={d}
                  href={href({ data: d, view: "dia" })}
                  className={`flex aspect-square flex-col items-center justify-center rounded-xl border ${
                    d === today ? "border-brand-500" : "border-transparent"
                  } ${n ? "bg-brand-50 dark:bg-brand-950" : "hover:bg-stone-100 dark:hover:bg-stone-800"} ${
                    d < today ? "opacity-50" : ""
                  }`}
                >
                  <span className="font-semibold">{Number(d.slice(8))}</span>
                  {n > 0 && <span className="text-[10px] text-brand-700 dark:text-brand-300">{n}</span>}
                </Link>
              );
            })}
          </div>
        </section>
      ) : week ? (
        /* Semana: quadro com cada profissional e quantos horários tem por dia */
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <Link
              href={href({ data: addDays(stripStart, -7) })}
              replace
              scroll={false}
              className="rounded-lg px-3 py-1 text-xl text-stone-500"
              aria-label="Semana anterior"
            >
              ‹
            </Link>
            <h2 className="text-center font-display text-lg font-semibold">{weekTitle}</h2>
            <Link
              href={href({ data: addDays(stripStart, 7) })}
              replace
              scroll={false}
              className="rounded-lg px-3 py-1 text-xl text-stone-500"
              aria-label="Próxima semana"
            >
              ›
            </Link>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white p-2 dark:border-stone-800 dark:bg-stone-900">
            <table className="w-full table-fixed border-separate border-spacing-1 text-center text-xs">
              <thead>
                <tr>
                  <th className="w-[4.75rem]" />
                  {weekDays.map((d) => (
                    <th
                      key={d}
                      className={`font-medium ${d === today ? "text-stone-900 dark:text-stone-100" : "text-stone-500"}`}
                    >
                      {WD[weekdayOf(d)]}
                      <span className="block text-[10px] font-normal">{Number(d.slice(8))}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shownPros.map((p) => (
                  <tr key={p.id}>
                    <th className="pr-1 text-left font-medium">
                      <span className="flex items-center gap-1.5">
                        <Avatar name={p.name} src={p.photo_url} size={22} />
                        <span className="max-w-16 truncate">
                          {p.id === myPro && !onlyMine ? "Eu" : p.name.split(" ")[0]}
                        </span>
                      </span>
                    </th>
                    {weekDays.map((d) => {
                      const n = proDayCount[`${p.id}|${d}`] ?? 0;
                      const off = !n && !(hours ?? []).some((x) => x.professional_id === p.id && x.weekday === weekdayOf(d));
                      const level = n / weekMax;
                      return (
                        <td key={d} className="p-0">
                          <Link
                            href={href({ data: d, prof: p.id, view: "dia" })}
                            className={`block rounded-lg py-2 font-semibold tabular-nums ${
                              off
                                ? "bg-stone-100 font-normal text-stone-400 dark:bg-stone-800"
                                : level > 0.75
                                  ? "bg-brand-300 text-stone-950"
                                  : level > 0.4
                                    ? "bg-brand-200 text-stone-900 dark:bg-brand-800 dark:text-white"
                                    : "bg-brand-100 text-stone-800 dark:bg-brand-950 dark:text-brand-100"
                            } ${d === day ? "ring-2 ring-stone-900 dark:ring-brand-300" : ""}`}
                          >
                            {off ? <span className="text-[10px]">folga</span> : n}
                          </Link>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {shownPros.length > 1 && (
                  <tr>
                    <th className="pr-1 text-left text-stone-500">Total</th>
                    {weekDays.map((d) => (
                      <td key={d} className="py-1 font-semibold tabular-nums text-stone-600 dark:text-stone-300">
                        {counts[d] ?? 0}
                      </td>
                    ))}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-center text-xs text-stone-500">
            Número = horários marcados. Toque num quadrado para abrir aquele dia.
          </p>
        </section>
      ) : (
        <>
          {/* Quando: data (toque para o calendário) e faixa de dias */}
          <DayNav day={day} today={today} pattern={href({ data: "__DIA__" })} />
          <DayStrip start={stripStart} selected={day} today={today} counts={counts} href={(d) => href({ data: d })} />

          {/* Resumo do dia */}
          <div className={`grid gap-2 ${showMoney ? "grid-cols-[1fr_1fr_1.35fr]" : "grid-cols-2"}`}>
            <SumStat label="Ocupados" value={String(active.length)} />
            <SumStat label="Livres" value={String(totalFree)} />
            {showMoney && <SumStat label="Previsto" value={formatPrice(expected)} />}
          </div>

          {avisos}

          {/* Filtro: todas as vagas, só livres ou só ocupadas */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-stone-200/70 p-1 text-center text-sm dark:bg-stone-800">
            {(["todas", "livres", "ocupadas"] as const).map((v) => (
              <Link
                key={v}
                href={href({ ver: v })}
                replace
                scroll={false}
                className={`rounded-lg py-1.5 transition ${
                  v === ver ? "bg-white font-semibold shadow-sm dark:bg-stone-950" : "text-stone-600 dark:text-stone-400"
                }`}
              >
                {v === "todas" ? "Todas" : v === "livres" ? "Livres" : "Ocupadas"}
              </Link>
            ))}
          </div>

          {/* O dia de cada profissional */}
          <div className="flex flex-col gap-4">
            {proDays.map((d) => {
              // Na visão do salão todo, quem está de folga e sem horários fica de fora
              if (!prof && !d.periods.length && !d.count) return null;
              const shown = d.items.filter(filterItem);
              const empty = (
                <p className="mx-3 mb-3 rounded-xl bg-stone-100 px-3 py-3 text-center text-sm text-stone-500 dark:bg-stone-900">
                  {!d.periods.length
                    ? "Não atende neste dia."
                    : ver === "ocupadas"
                      ? "Nenhum horário ocupado."
                      : "Sem vagas livres restantes."}
                </p>
              );
              const listOf = (items: Item[]) => (
                <ol className="flex flex-col gap-1.5 px-3 pb-3">{items.map((i) => renderItem(i, d))}</ol>
              );
              // o que já passou fica recolhido; aparecem os próximos
              const firstNext = shown.findIndex((i) => i.end > nowMin);
              const from = firstNext < 0 ? Math.max(0, shown.length - 2) : firstNext;
              const bar = d.bar && (
                <div className="mx-4 mb-3 flex h-1.5 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
                  <span className="h-full bg-emerald-500" style={{ width: `${d.bar.done}%` }} />
                  <span className="h-full bg-brand-400" style={{ width: `${d.bar.booked}%` }} />
                </div>
              );
              const info = d.worked
                ? `${d.count} ocupado${d.count === 1 ? "" : "s"} · ${d.freeCount} livre${d.freeCount === 1 ? "" : "s"} · ${d.worked}`
                : "Folga neste dia";

              if (!prof) {
                // salão todo: cartão por profissional com os próximos horários e o dia todo ao tocar
                const preview = shown.slice(from, from + 3);
                return (
                  <section
                    key={d.p.id}
                    className="overflow-hidden rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900"
                  >
                    <Link href={href({ prof: d.p.id })} className="flex items-center gap-2.5 px-4 pb-2 pt-3">
                      <Avatar name={d.p.name} src={d.p.photo_url} size={34} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold leading-tight">{d.p.name}</p>
                        <p className="truncate text-xs text-stone-500">{info}</p>
                      </div>
                      <span className="text-stone-400" aria-hidden>
                        ›
                      </span>
                    </Link>
                    {bar}
                    {shown.length === 0 ? (
                      empty
                    ) : shown.length <= preview.length + 1 ? (
                      listOf(shown)
                    ) : (
                      <DayExpander preview={listOf(preview)} more={`Ver o dia todo de ${d.p.name.split(" ")[0]}`}>
                        {listOf(shown)}
                      </DayExpander>
                    )}
                  </section>
                );
              }

              // uma pessoa: o dia inteiro, com o que já passou recolhido
              const past = shown.slice(0, from);
              const rest = shown.slice(from);
              return (
                <section
                  key={d.p.id}
                  className="overflow-hidden rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900"
                >
                  <div className="px-4 pb-2 pt-3">
                    <p className="text-xs text-stone-500">
                      {isMe ? (d.worked ? `Seu expediente: ${d.worked}` : "Folga neste dia") : `${d.p.name} · ${info}`}
                    </p>
                  </div>
                  {bar}
                  {shown.length === 0 ? (
                    empty
                  ) : (
                    <>
                      {past.length > 2 ? (
                        <details className="group/past px-3 pb-1.5">
                          <summary className="cursor-pointer list-none rounded-xl py-1.5 text-center text-sm text-stone-500 [&::-webkit-details-marker]:hidden">
                            <span className="group-open/past:hidden">
                              {past.length} horário{past.length === 1 ? "" : "s"} que já passaram ▾
                            </span>
                            <span className="hidden group-open/past:inline">Esconder os que já passaram ▴</span>
                          </summary>
                          <ol className="flex flex-col gap-1.5">{past.map((i) => renderItem(i, d))}</ol>
                        </details>
                      ) : (
                        past.length > 0 && (
                          <ol className="flex flex-col gap-1.5 px-3 pb-1.5">{past.map((i) => renderItem(i, d))}</ol>
                        )
                      )}
                      {rest.length > 0 && listOf(rest)}
                    </>
                  )}
                </section>
              );
            })}
            {/* horários de profissionais que não estão na lista (ex.: excluídos) */}
            {list.some((r) => !proIds.includes(r.professional_id) && r.status !== "cancelled") && !prof && (
              <ol className="flex flex-col gap-1.5">
                {list
                  .filter((r) => !proIds.includes(r.professional_id) && r.status !== "cancelled")
                  .map((r) => (
                    <AppointmentRow key={r.id} r={r} {...rowProps} showPro />
                  ))}
              </ol>
            )}
          </div>

        </>
      )}

      {view !== "dia" && avisos}

      <Link
        href={`/painel/agenda/livres?data=${day}${prof && !onlyMine ? `&prof=${prof}` : ""}`}
        className="self-center text-sm text-stone-500 underline-offset-4 hover:underline"
      >
        Ver lista de horários livres para enviar a clientes
      </Link>
    </main>
  );
}

function SumStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-stone-200 bg-white px-2.5 py-2 dark:border-stone-800 dark:bg-stone-900">
      <p className="truncate text-[11px] text-stone-500">{label}</p>
      <p className="whitespace-nowrap font-display text-lg font-semibold tabular-nums leading-tight">{value}</p>
    </div>
  );
}

/** Uma linha por horário. Toque para abrir as ações (WhatsApp, atendido, faltou...). */
function AppointmentRow({
  r,
  tz,
  returnTo,
  salonName,
  salonUrl,
  showMoney,
  showPro = false,
  confirmedIds,
}: {
  confirmedIds?: Set<string>;
  r: Row;
  tz: string;
  returnTo: string;
  salonName: string;
  salonUrl: string;
  showMoney: boolean;
  showPro?: boolean;
}) {
  const st = STATUS[r.status];
  const name = r.client?.name ?? "Cliente";
  const action = (status: AppointmentStatus, label: string, cls = "") => (
    <form action={setStatus}>
      <input type="hidden" name="id" value={r.id} />
      <input type="hidden" name="status" value={status} />
      <input type="hidden" name="return_to" value={returnTo} />
      <button
        className={`rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium dark:border-stone-700 dark:bg-stone-900 ${cls}`}
      >
        {label}
      </button>
    </form>
  );

  return (
    <li>
      <details
        className={`group overflow-hidden rounded-xl border border-stone-200 bg-white open:shadow-sm dark:border-stone-800 dark:bg-stone-900 ${
          r.status === "cancelled" ? "opacity-60" : ""
        }`}
      >
        <summary className="flex cursor-pointer list-none items-center gap-3 py-2.5 pr-3">
          <span className={`w-1 self-stretch rounded-r-full ${st.bar}`} aria-hidden />
          <span className="w-12 shrink-0 font-mono text-sm font-semibold tabular-nums">
            {formatTime(r.starts_at, tz)}
          </span>
          <span className="min-w-0 flex-1">
            <span className={`block truncate font-medium ${r.status === "cancelled" ? "line-through" : ""}`}>
              {name}
            </span>
            <span className="block truncate text-xs text-stone-500">
              {r.service?.name} · até {formatTime(r.ends_at, tz)}
              {showPro ? ` · ${r.professional?.name}` : ""}
            </span>
            {r.status === "confirmed" && (
              <span className="mt-1 block">
                <PrefsBadges p={r.prefs} compact />
              </span>
            )}
          </span>
          {r.status === "confirmed" && confirmedIds?.has(r.id) && (
            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
              ✓ confirmou
            </span>
          )}
          {r.status !== "confirmed" && (
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${st.pill}`}>{st.label}</span>
          )}
          <span className="text-stone-400 transition group-open:rotate-90" aria-hidden>
            ›
          </span>
        </summary>
        <div className="flex flex-col gap-3 border-t border-stone-100 bg-stone-50 px-4 py-3 dark:border-stone-800 dark:bg-stone-950/40">
          <p className="text-xs text-stone-500">
            {r.professional?.name}
            {showMoney ? ` · ${formatPrice(r.price_cents)}` : ""}
            {r.source === "salon" ? " · marcado no salão" : " · marcado pelo cliente"}
            {r.notes ? ` · Obs.: ${r.notes}` : ""}
          </p>
          <PrefsBadges p={r.prefs} />
          <div className="flex flex-wrap gap-2">
            {r.client?.phone && (
              <a
                href={whatsappLink(
                  r.client.phone,
                  `Olá ${name}! Passando para lembrar do seu horário de ${r.service?.name} às ${formatTime(r.starts_at, tz)} no ${salonName}. Te esperamos!`,
                )}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg bg-[#1f9d55] px-3 py-1.5 text-xs font-semibold text-white"
              >
                WhatsApp
              </a>
            )}
            {r.status === "confirmed" && (
              <>
                {action("completed", "✓ Atendido", "text-emerald-700 dark:text-emerald-300")}
                {action("no_show", "Faltou")}
                {action("cancelled", "Desmarcar", "text-red-600")}
              </>
            )}
            {r.status === "completed" && r.client?.phone && (
              <a
                href={whatsappLink(
                  r.client.phone,
                  `Olá ${name}! Obrigado pela visita no ${salonName}. Pode avaliar seu atendimento? Leva 10 segundos: ${salonUrl}/agendamento/${r.manage_token}#avaliar`,
                )}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-amber-500 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-400"
              >
                ★ Pedir avaliação
              </a>
            )}
            {(r.status === "completed" || r.status === "no_show") && action("confirmed", "Desfazer")}
          </div>
        </div>
      </details>
    </li>
  );
}
