import Link from "next/link";
import { cookies, headers } from "next/headers";
import { CopyButton } from "@/components/copy-button";
import { DayNav } from "@/components/day-nav";
import { DayStrip } from "@/components/day-strip";
import { DayExpander } from "@/components/day-expander";
import { RememberView } from "@/components/remember-view";
import { Avatar, Notice } from "@/components/ui";
import { formatPhone, formatPrice, whatsappLink } from "@/lib/format";
import { getSalonAccess } from "@/lib/access";
import { can } from "@/lib/permissions";
import { hasFeature } from "@/lib/plans";
import { getSalonPlan, requireSalon } from "@/lib/session";
import { addDays, dayKey, formatTime, isValidDay, reminderDay, shortDay, todayIn, weekdayOf, zonedToDate } from "@/lib/time";
import { type DayOverride, hasOverride, loadDayOverrides, periodsOn } from "@/lib/work-hours";
import type { AppointmentStatus } from "@/lib/types";
import { buildTimeline, fromMin, minutesInDay, toMin, type Busy, type Segment } from "@/lib/timeline";
import { PREFS_COLUMNS, PrefsBadges, type ClientPrefs } from "@/lib/preferences";
import { removeFreeSlot, removeWalkIn, restoreBlock, setStatus } from "./actions";
import { BaixaForm } from "./baixa-form";
import { AgendaConsulta } from "./consulta";
import { loadPayments, loadPending, paidLabel, PAYMENT_COLUMNS, type Payment } from "@/lib/caixa";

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
  /** Serviço acrescentado com horário estendido: id do atendimento original. */
  extraOf?: string | null;
  /** Serviços acrescentados dentro do mesmo horário (somados no card do original). */
  extras?: { name: string; price_cents: number }[];
  /** Carteira de preferências do cliente (bebida, conversa, ar, alergias). */
  prefs?: ClientPrefs | null;
  client: { name: string | null; phone: string } | null;
  service: { name: string } | null;
  professional: { name: string } | null;
  /** Marcado por outra pessoa (pai para o filho): para quem é o horário. */
  for_name?: string | null;
  /** Baixa do pagamento (se já foi feita). */
  payment?: Payment | null;
  /** Já terminou e ninguém deu baixa. */
  semBaixa?: boolean;
};

/** Nome que aparece na Agenda: "Joãozinho (de Carlos)" quando o pai marcou para o filho. */
function clientLabel(r: Pick<Row, "client" | "for_name">) {
  const owner = r.client?.name?.trim() || "Cliente";
  return r.for_name ? `${r.for_name} (de ${owner.split(/\s+/)[0]})` : owner;
}

type WaitRow = {
  id: string;
  professional_id: string | null;
  created_at: string;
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
  searchParams: Promise<{
    view?: string;
    data?: string;
    prof?: string;
    ver?: string;
    modo?: string;
    abrir?: string;
    livre?: string;
    bloq?: string;
    erro?: string;
    ok?: string;
    aba?: string;
    baixa?: string;
    volta?: string;
  }>;
}) {
  const q = await searchParams;
  const { supabase, membership } = await requireSalon({ readOnlyOk: true });
  // acesso restrito pelo administrador: só consulta, sem nenhum botão que grava
  if ((await getSalonAccess(membership.salon.id)).level !== "liberado")
    return <AgendaConsulta supabase={supabase} membership={membership} data={q.data} />;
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
  // Aba do dia no celular: horários, encaixes, lista de espera ou desmarcados
  const aba: "horarios" | "encaixes" | "espera" | "desmarcados" =
    q.aba === "encaixes" || q.aba === "espera" || q.aba === "desmarcados" ? q.aba : "horarios";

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
  const jar = await cookies();
  const wanted = q.prof ?? jar.get("painel_ver")?.value ?? "todos";
  // Salão com um profissional só: "salão todo" é a agenda dele, então já abre nela
  // (com "Um por linha" ou "Manhã e tarde", que é o jeito de ver uma pessoa)
  const prof = onlyMine
    ? (myPro ?? NONE)
    : proList.some((p) => p.id === wanted)
      ? wanted
      : proList.length === 1
        ? proList[0].id
        : "";
  const mine = prof ? { professional_id: prof } : {};
  const isMe = onlyMine || (!!myPro && prof === myPro);
  // Como ver o dia (a escolha fica guardada): salão todo em lista ou quadro;
  // uma pessoa com um horário por linha ou manhã e tarde lado a lado
  const pessoa = !!prof;
  const modoCookie = pessoa ? "agenda_modo1" : "agenda_modo";
  const modoRaw = q.modo ?? jar.get(modoCookie)?.value;
  const modo = pessoa ? (modoRaw === "turnos" ? "turnos" : "linhas") : modoRaw === "quadro" ? "quadro" : "lista";

  const href = (
    p: Partial<{ data: string; prof: string; view: "dia" | "semana" | "mes"; ver: string; modo: string; aba: string }>,
  ) => {
    const s = new URLSearchParams({ data: p.data ?? day });
    if (!onlyMine) s.set("prof", (p.prof ?? prof) || "todos");
    const v = p.view ?? view;
    if (v !== "dia") s.set("view", v);
    // trocando de pessoa, o jeito de ver vem do que ficou guardado para ela
    else if (p.modo || p.prof === undefined || (p.prof || "") === prof) s.set("modo", p.modo ?? modo);
    const f = p.ver ?? ver;
    if (f !== "todas") s.set("ver", f);
    const t = p.aba ?? aba;
    if (t !== "horarios" && v === "dia") s.set("aba", t);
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

  // para quem é o horário (pai marcou para o filho). Coluna nova: sem o SQL, só não mostra
  const allIds = (rows ?? []).map((r) => r.id);
  if (allIds.length) {
    const { data: forRows } = await supabase
      .from("appointments")
      .select("id, for_name")
      .in("id", allIds)
      .not("for_name", "is", null)
      .returns<{ id: string; for_name: string }[]>();
    const forName = new Map((forRows ?? []).map((f) => [f.id, f.for_name]));
    for (const r of rows ?? []) r.for_name = forName.get(r.id) ?? null;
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
  const [{ data: hours }, { data: blocks }, overrides] =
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
          // expediente diferente num dia só (ex.: 24/12 das 03:00 às 23:59)
          loadDayOverrides(supabase, proIds, week ? stripStart : day, week ? addDays(stripStart, 6) : day),
        ])
      : [{ data: [] }, { data: [] }, [] as DayOverride[]];

  let list = rows ?? [];
  // Serviços acrescentados no atendimento (ex.: marcou corte e pediu barba).
  // Os feitos dentro do mesmo horário somem da lista e entram no card do
  // original (nome + valor somados). Os que estenderam o horário ficam como
  // um card próprio, ligado ao original. (Se o SQL não rodou, só não aparece.)
  if (list.length) {
    const { data: ex } = await supabase
      .from("appointments")
      .select("id, extra_of, extra_inside")
      .in("id", list.map((r) => r.id))
      .not("extra_of", "is", null)
      .returns<{ id: string; extra_of: string; extra_inside: boolean }[]>();
    const inside = new Set<string>();
    const byId = new Map(list.map((r) => [r.id, r]));
    for (const e of ex ?? []) {
      const r = byId.get(e.id);
      const parent = byId.get(e.extra_of);
      if (!r) continue;
      if (e.extra_inside && parent) {
        inside.add(e.id);
        parent.extras = [...(parent.extras ?? []), { name: r.service?.name ?? "Serviço", price_cents: r.price_cents }];
        parent.price_cents += r.price_cents;
      } else r.extraOf = e.extra_of;
    }
    if (inside.size) list = list.filter((r) => !inside.has(r.id));
    for (const r of list)
      if (r.extras?.length && r.service)
        r.service = { name: [r.service.name, ...r.extras.map((x) => x.name)].join(" + ") };
  }
  // Preferências dos clientes do dia (se a coluna ainda não existir no banco, só não mostra)
  const clientIds = [...new Set(list.map((r) => r.client_id).filter((x): x is string => !!x))];
  if (clientIds.length && view === "dia" && hasFeature(await getSalonPlan(salon.id), "preferencias_cliente")) {
    const { data: prefRows } = await supabase
      .from("clients")
      .select(`id, ${PREFS_COLUMNS}`)
      .in("id", clientIds)
      .returns<(ClientPrefs & { id: string })[]>();
    const byId = new Map((prefRows ?? []).map((p) => [p.id, p]));
    for (const r of list) r.prefs = r.client_id ? byId.get(r.client_id) ?? null : null;
  }
  const active = list.filter((r) => r.status !== "cancelled");
  // Encaixes do dia: atendidos sem horário marcado. Contam no dia, mas ficam fora
  // da linha do tempo e não ocupam vaga. (Se o SQL do encaixe não rodou, só não aparece.)
  const walkInIds = new Set<string>();
  if (active.length) {
    const { data: wi } = await supabase
      .from("appointments")
      .select("id")
      .in("id", active.map((r) => r.id))
      .eq("walk_in", true)
      .returns<{ id: string }[]>();
    for (const w of wi ?? []) walkInIds.add(w.id);
  }
  const walkIns = active
    .filter((r) => walkInIds.has(r.id))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const timelineList = list.filter((r) => !walkInIds.has(r.id));
  const cancelledToday = list.filter((r) => r.status === "cancelled");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const salonUrl = `${proto}://${host}/${salon.slug}`;
  const nowMin = day === today ? minutesInDay(new Date().toISOString(), day, tz) : day < today ? 24 * 60 : 0;

  // Baixa do pagamento: quem já pagou e quem terminou sem baixa (só a partir de quando
  // o salão passou a controlar). Sem o SQL da baixa, a Agenda segue como antes.
  const baixaDesde = salon.baixa_desde ?? null;
  const payments = baixaDesde ? await loadPayments(supabase, list.map((r) => r.id)) : null;
  const baixaOn = !!payments;
  if (payments)
    for (const r of list) {
      r.payment = payments.get(r.id) ?? null;
      r.semBaixa =
        !r.extraOf &&
        !r.payment &&
        (r.status === "completed" || (r.status === "confirmed" && Date.parse(r.ends_at) <= Date.now())) &&
        Date.parse(r.starts_at) >= Date.parse(baixaDesde!);
    }
  const pendingAll = baixaOn ? await loadPending(supabase, salon.id, onlyMine || (!!prof && prof === myPro)) : [];
  const pendingShown = prof ? pendingAll.filter((x) => x.professional_id === prof) : pendingAll;

  const monthTitle = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${monthFrom}T12:00:00Z`),
  );
  const shiftMonth = (dir: 1 | -1) => {
    const d = new Date(`${monthFrom}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + dir);
    return d.toISOString().slice(0, 10);
  };
  const canAddService = can(membership, "acrescentar_servico");
  const rowProps = { tz, returnTo, salonName: salon.name, salonUrl, showMoney, confirmedIds, canAddService, baixaOn };
  const baixaHref = (id: string) => `${returnTo}&baixa=${id}`;

  // Lista de espera do dia: quem pediu aviso se abrir vaga. O salão pode
  // mandar a mensagem à mão pelo WhatsApp (vale mesmo sem WhatsApp automático).
  // Se o SQL das automações não rodou, a consulta falha e a parte só não aparece.
  const waitOn = hasFeature(await getSalonPlan(salon.id), "lista_espera");
  const { data: waitRows } =
    view === "dia" && waitOn
      ? await (() => {
          let wq = supabase
            .from("waitlist_entries")
            .select("id, professional_id, created_at, client:clients(name, phone), service:services(name), professional:professionals(name)")
            .eq("salon_id", salon.id)
            .eq("day", day)
            .eq("status", "waiting")
            .order("created_at");
          // de uma pessoa só: quem pediu essa pessoa ou "qualquer profissional"
          if (prof) wq = wq.or(`professional_id.eq.${prof},professional_id.is.null`);
          return wq.returns<WaitRow[]>();
        })()
      : { data: [] as WaitRow[] };
  const waiting = waitRows ?? [];
  const dayWords = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );
  const waitText = (first: string, service: string) =>
    `Oi${first ? `, ${first}` : ""}! Aqui é do ${salon.name}. Abriu uma vaga ${day === today ? "hoje" : `para ${dayWords}`} e você está na nossa lista de espera${service ? ` de ${service}` : ""}. Quem agendar primeiro garante o horário: ${salonUrl}`;

  // O dia de cada profissional: horários, bloqueios e vagas livres (vagas seguidas viram um trecho só)
  const proDays = shownPros.map((p) => {
    const periods = periodsOn(hours ?? [], overrides, p.id, day).map((x) => ({
      start: toMin(x.start_time),
      end: toMin(x.end_time),
    }));
    const busy: Busy<Ref>[] = [
      ...timelineList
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
    const count = busy.filter((b) => b.kind === "appt").length + walkIns.filter((r) => r.professional_id === p.id).length;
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
      shownPros.some((p) => periodsOn(hours ?? [], overrides, p.id, d).length || proDayCount[`${p.id}|${d}`]),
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
  // Partes do dia fora da linha do tempo: encaixes, lista de espera e desmarcados.
  // No celular ficam em abas; no computador ficam numa coluna ao lado dos horários.
  const canRemoveWalkIn = (r: Row) => membership.role === "owner" || !onlyMine || r.professional_id === myPro;
  // Divulgar os horários livres (arte + texto) de quem está na tela, a partir deste dia
  const livresHref = (dias: number) =>
    `/painel/agenda/livres?data=${day < today ? today : day}&dias=${dias}${prof && !onlyMine ? `&prof=${prof}` : ""}`;
  const shareFree = (
    <Link
      href={livresHref(7)}
      className="flex items-center gap-3 rounded-xl border border-fuchsia-200 bg-gradient-to-r from-fuchsia-50 to-orange-50 px-3 py-2.5 text-sm transition hover:from-fuchsia-100 hover:to-orange-100 dark:border-fuchsia-900/60 dark:from-fuchsia-950/30 dark:to-orange-950/20"
    >
      <span aria-hidden className="text-xl leading-none">
        📣
      </span>
      <span className="min-w-0 flex-1">
        <b className="block">Compartilhar horários livres</b>
        <span className="block text-xs text-stone-500">
          Arte do salão com os dias e horários em aberto {prof ? "deste profissional" : "de todos ou de um profissional"}
        </span>
      </span>
      <span className="font-semibold text-fuchsia-700 dark:text-fuchsia-300">›</span>
    </Link>
  );
  const encaixeHref = `/painel/agenda/encaixe?data=${day <= today ? day : today}${prof && !onlyMine ? `&prof=${prof}` : ""}`;
  const emptyNote = (t: string) => (
    <p className="rounded-xl bg-stone-100 px-3 py-3 text-center text-sm text-stone-500 dark:bg-stone-800/60">{t}</p>
  );
  const encaixesBody = (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-stone-500">
        Atendidos sem horário marcado. Já contam no dia e na comissão, e não ocupam vaga.
        {showMoney && walkIns.length > 0 ? ` Total: ${formatPrice(walkIns.reduce((n, r) => n + r.price_cents, 0))}.` : ""}
      </p>
      {walkIns.length === 0 && emptyNote("Nenhum encaixe neste dia.")}
      {walkIns.length > 0 && (
        <ul className="flex flex-col gap-2">
          {walkIns.map((r) => (
            <li
              key={r.id}
              className="flex items-center justify-between gap-2 rounded-xl border-l-4 border-violet-400 bg-violet-50 px-3 py-2 text-sm dark:bg-violet-950/40"
            >
              <span className="min-w-0">
                <b className="block truncate">{clientLabel(r)}</b>
                <span className="block text-xs text-stone-500">
                  {r.service?.name} · {r.professional?.name}
                  {showMoney ? ` · ${formatPrice(r.price_cents)}` : ""}
                  {dayKey(r.starts_at, tz) === today ? ` · às ${formatTime(r.starts_at, tz)}` : ""}
                  {r.notes ? ` · Obs.: ${r.notes}` : ""}
                </span>
              </span>
              {baixaOn && (
                <Link
                  href={baixaHref(r.id)}
                  scroll={false}
                  className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                    r.payment
                      ? "border border-emerald-300 text-emerald-800 dark:border-emerald-800 dark:text-emerald-200"
                      : "bg-amber-500 text-white"
                  }`}
                >
                  {r.payment ? "Pago" : "💰 Baixa"}
                </Link>
              )}
              {canRemoveWalkIn(r) && (
                <form action={removeWalkIn} className="shrink-0">
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="return_to" value={returnTo} />
                  <button
                    title="Apagar este encaixe (lançado errado)"
                    className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 dark:border-stone-700 dark:bg-stone-900 dark:hover:bg-red-950/40"
                  >
                    Apagar
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {day <= today && (
        <Link
          href={encaixeHref}
          className="rounded-xl border border-dashed border-violet-300 px-3 py-2.5 text-center text-sm font-semibold text-violet-800 hover:bg-violet-50 dark:border-violet-800 dark:text-violet-200 dark:hover:bg-violet-950/40"
        >
          + Lançar encaixe
        </Link>
      )}
    </div>
  );
  const esperaBody = (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-stone-500">
        Quem pediu aviso se abrir vaga, por ordem de chegada. Abriu vaga? Toque em WhatsApp para mandar o aviso pronto.
      </p>
      {waiting.length === 0 && emptyNote("Ninguém na lista de espera deste dia.")}
      {waiting.length > 0 && (
        <ul className="flex flex-col gap-2">
          {waiting.map((w) => {
            const first = String(w.client?.name ?? "").trim().split(/\s+/)[0] ?? "";
            const text = waitText(first, w.service?.name ?? "");
            return (
              <li
                key={w.id}
                className="flex flex-col gap-2 rounded-xl border-l-4 border-sky-400 bg-sky-50 px-3 py-2 text-sm dark:bg-sky-950/40"
              >
                <span className="min-w-0">
                  <b>{w.client?.name ?? "Cliente"}</b> · {w.service?.name}
                  <span className="block text-xs text-stone-500">
                    {formatPhone(w.client?.phone)} · {w.professional?.name ? `com ${w.professional.name}` : "qualquer profissional"}
                  </span>
                </span>
                <span className="flex gap-1.5">
                  <a
                    href={whatsappLink(w.client?.phone, text)}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    WhatsApp
                  </a>
                  <CopyButton text={text} label="Copiar" />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {waiting.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-stone-500">
          <span>Mensagem igual para todos (sem o nome):</span>
          <CopyButton text={waitText("", "")} label="Copiar mensagem" />
        </div>
      )}
    </div>
  );
  const freedList = freed ?? [];
  const liberadasBody = freedList.length > 0 && (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
        Vagas que clientes liberaram ({freedList.length})
      </p>
      <p className="text-xs text-stone-500">Horários dos próximos dias que vagaram. Copie o aviso para divulgar.</p>
      <ul className="flex flex-col gap-2">
        {freedList.map((f) => {
          const text = `Vagou um horário! ${shortDay(dayKey(f.starts_at, tz))} às ${formatTime(f.starts_at, tz)} com ${f.professional?.name}. Agende pelo link: ${salonUrl}/agendar`;
          return (
            <li
              key={f.id}
              className="flex items-center justify-between gap-2 rounded-xl border-l-4 border-amber-400 bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950/40"
            >
              <span className="min-w-0">
                <b>
                  {shortDay(dayKey(f.starts_at, tz))} {formatTime(f.starts_at, tz)}
                </b>
                <span className="block truncate text-xs text-stone-500">
                  {f.professional?.name} · {f.service?.name}
                </span>
              </span>
              <CopyButton text={text} label="Copiar aviso" />
            </li>
          );
        })}
      </ul>
    </div>
  );
  const desmarcadosBody = (
    <div className="flex flex-col gap-3">
      {cancelledToday.length === 0
        ? emptyNote("Ninguém desmarcou neste dia.")
        : (
          <ol className="flex flex-col gap-1.5">
            {cancelledToday.map((r) => (
              <AppointmentRow key={r.id} r={r} {...rowProps} showPro={!prof} />
            ))}
          </ol>
        )}
      {liberadasBody}
      {shareFree}
    </div>
  );
  // Quadro do dia: fica como era antes da reorganização (pedido do dono),
  // com os avisos do dia empilhados acima do quadro, numa coluna só.
  const avisosQuadro = (
    <>
      {/* Encaixes do dia */}
      {view === "dia" && walkIns.length > 0 && ver !== "livres" && (
        <details className="group rounded-2xl border border-violet-200 bg-violet-50 px-4 py-3 dark:border-violet-900 dark:bg-violet-950" open>
          <summary className="flex cursor-pointer list-none items-center justify-between text-sm text-violet-900 dark:text-violet-200 [&::-webkit-details-marker]:hidden">
            <span>
              ⚡ <b>{walkIns.length}</b> {walkIns.length === 1 ? "encaixe" : "encaixes"} neste dia
              {showMoney ? ` · ${formatPrice(walkIns.reduce((n, r) => n + r.price_cents, 0))}` : ""}
            </span>
            <span className="transition group-open:rotate-180" aria-hidden>
              ▾
            </span>
          </summary>
          <p className="mt-2 text-xs text-violet-900/80 dark:text-violet-200/80">
            Atendidos sem horário marcado. Já contam no dia e na comissão, e não ocupam vaga.
          </p>
          <ul className="mt-2 flex flex-col gap-2">
            {walkIns.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-sm dark:bg-stone-900"
              >
                <span className="min-w-0">
                  <b>{r.client?.name ?? "Cliente"}</b> · {r.service?.name}
                  <span className="block text-xs text-stone-500">
                    {r.professional?.name}
                    {showMoney ? ` · ${formatPrice(r.price_cents)}` : ""}
                    {dayKey(r.starts_at, tz) === today ? ` · lançado às ${formatTime(r.starts_at, tz)}` : ""}
                    {r.notes ? ` · Obs.: ${r.notes}` : ""}
                  </span>
                </span>
                {baixaOn && (
                  <Link
                    href={baixaHref(r.id)}
                    scroll={false}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      r.payment
                        ? "border border-emerald-300 text-emerald-800 dark:border-emerald-800 dark:text-emerald-200"
                        : "bg-amber-500 text-white"
                    }`}
                  >
                    {r.payment ? "Pago" : "💰 Baixa"}
                  </Link>
                )}
                {(membership.role === "owner" || !onlyMine || r.professional_id === myPro) && (
                  <form action={removeWalkIn}>
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="return_to" value={returnTo} />
                    <button
                      title="Apagar este encaixe (lançado errado)"
                      className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 dark:border-stone-700 dark:hover:bg-red-950/40"
                    >
                      Apagar
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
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
      {/* Lista de espera do dia */}
      {view === "dia" && waiting.length > 0 && (
        <details className="group rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 dark:border-sky-900 dark:bg-sky-950" open={waiting.length <= 3}>
          <summary className="flex cursor-pointer list-none items-center justify-between text-sm text-sky-900 dark:text-sky-200 [&::-webkit-details-marker]:hidden">
            <span>
              🔔 <b>{waiting.length}</b> {waiting.length === 1 ? "pessoa" : "pessoas"} na lista de espera deste dia
            </span>
            <span className="transition group-open:rotate-180" aria-hidden>
              ▾
            </span>
          </summary>
          <p className="mt-2 text-xs text-sky-900/80 dark:text-sky-200/80">
            Abriu vaga? Toque em WhatsApp para mandar o aviso pronto, ou copie a mensagem. Por ordem de chegada na lista.
          </p>
          <ul className="mt-2 flex flex-col gap-2">
            {waiting.map((w) => {
              const first = String(w.client?.name ?? "").trim().split(/\s+/)[0] ?? "";
              const text = waitText(first, w.service?.name ?? "");
              return (
                <li
                  key={w.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-sm dark:bg-stone-900"
                >
                  <span className="min-w-0">
                    <b>{w.client?.name ?? "Cliente"}</b> · {w.service?.name}
                    <span className="block text-xs text-stone-500">
                      {formatPhone(w.client?.phone)} · {w.professional?.name ? `com ${w.professional.name}` : "qualquer profissional"}
                    </span>
                  </span>
                  <span className="flex gap-1.5">
                    <a
                      href={whatsappLink(w.client?.phone, text)}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
                    >
                      WhatsApp
                    </a>
                    <CopyButton text={text} label="Copiar" />
                  </span>
                </li>
              );
            })}
          </ul>
          {waiting.length > 1 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-sky-200 pt-3 text-xs text-sky-900 dark:border-sky-900 dark:text-sky-200">
              <span>Mensagem igual para todos (sem o nome), para colar onde quiser:</span>
              <CopyButton text={waitText("", "")} label="Copiar mensagem" />
            </div>
          )}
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

  const extras = [
    { id: "encaixes" as const, label: "Encaixes", title: "⚡ Encaixes do dia", n: walkIns.length, body: encaixesBody },
    ...(waitOn ? [{ id: "espera" as const, label: "Espera", title: "🔔 Lista de espera", n: waiting.length, body: esperaBody }] : []),
    {
      id: "desmarcados" as const,
      label: "Desmarcou",
      title: "Desmarcados",
      n: cancelledToday.length + freedList.length,
      body: desmarcadosBody,
    },
  ];
  // Mesmo cartão das outras telas do painel, com título e número
  const extraCard = (e: (typeof extras)[number]) => (
    <section
      key={e.id}
      className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900"
    >
      <h2 className="mb-2 flex items-center justify-between font-semibold">
        <span>{e.title}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${e.n ? "bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-200" : "bg-stone-100 text-stone-500 dark:bg-stone-800"}`}
        >
          {e.n}
        </span>
      </h2>
      {e.body}
    </section>
  );

  // Quadro do dia: uma coluna por profissional, com as horas na lateral (como agenda de papel)
  const boardCols = proDays.filter((d) => prof || d.periods.length || d.count);
  const boardStart = (() => {
    const xs = boardCols.flatMap((d) => [...d.periods.map((x) => x.start), ...d.items.map((i) => i.start)]);
    return xs.length ? Math.floor(Math.min(...xs) / 60) * 60 : 8 * 60;
  })();
  const boardEnd = (() => {
    const xs = boardCols.flatMap((d) => [...d.periods.map((x) => x.end), ...d.items.map((i) => i.end)]);
    return xs.length ? Math.min(24 * 60, Math.ceil(Math.max(...xs) / 60) * 60) : 20 * 60;
  })();
  const PPM = 1.1; // pixels por minuto
  const y = (m: number) => Math.round((Math.max(boardStart, Math.min(boardEnd, m)) - boardStart) * PPM);
  const withParam = (k: string, v: string) => `${href({})}&${k}=${encodeURIComponent(v)}`;
  const hoursList = Array.from({ length: (boardEnd - boardStart) / 60 + 1 }, (_, i) => boardStart + i * 60);
  const board = (
    <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
      <div className="overflow-x-auto">
        <div style={{ minWidth: 36 + boardCols.length * 78 }}>
          {/* nomes */}
          <div className="sticky top-0 z-10 flex border-b border-stone-100 bg-white dark:border-stone-800 dark:bg-stone-900">
            <span className="w-9 shrink-0" />
            {boardCols.map((d) => (
              <Link
                key={d.p.id}
                href={href({ prof: d.p.id, modo: "lista" })}
                className="flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 py-2"
              >
                <Avatar name={d.p.name} src={d.p.photo_url} size={24} />
                <span className="max-w-full truncate text-xs font-semibold">
                  {d.p.id === myPro && !onlyMine ? "Eu" : d.p.name.split(" ")[0]}
                </span>
                <span className="text-[10px] text-stone-500">
                  {d.periods.length ? `${d.count} marc. · ${d.freeCount} livre${d.freeCount === 1 ? "" : "s"}` : "folga"}
                </span>
              </Link>
            ))}
          </div>
          <div className="relative flex" style={{ height: y(boardEnd) + 8 }}>
            {/* horas */}
            <div className="relative w-9 shrink-0">
              {hoursList.map((m) => (
                <span
                  key={m}
                  className="absolute right-1 -translate-y-1/2 text-[10px] tabular-nums text-stone-400"
                  style={{ top: y(m) + 4 }}
                >
                  {fromMin(m)}
                </span>
              ))}
            </div>
            {hoursList.map((m) => (
              <span
                key={`l${m}`}
                className="pointer-events-none absolute left-9 right-0 border-t border-stone-100 dark:border-stone-800"
                style={{ top: y(m) + 4 }}
              />
            ))}
            {day === today && nowMin > boardStart && nowMin < boardEnd && (
              <span
                className="pointer-events-none absolute left-8 right-0 z-[5] border-t-2 border-red-500"
                style={{ top: y(nowMin) + 4 }}
              />
            )}
            {boardCols.map((d) => (
              <div key={d.p.id} className="relative min-w-0 flex-1 border-l border-stone-100 dark:border-stone-800">
                {/* fora do expediente fica cinza */}
                {d.periods.length === 0 && <div className="absolute inset-0 bg-stone-50 dark:bg-stone-950/40" />}
                {d.items.map((i) => {
                  const top = y(i.start) + 5;
                  const h = Math.max(14, y(i.end) - y(i.start) - 2);
                  if (i.kind === "appt") {
                    const past = i.r.status === "completed" || (i.r.status === "confirmed" && i.end <= nowMin);
                    const tone =
                      i.r.status === "no_show"
                        ? "border-amber-500 bg-amber-50 dark:bg-amber-950/60"
                        : past
                          ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60"
                          : "border-fuchsia-500 bg-fuchsia-50 dark:bg-fuchsia-950/60";
                    return (
                      <Link
                        key={i.r.id}
                        href={withParam("abrir", i.r.id)}
                        scroll={false}
                        className={`absolute inset-x-0.5 overflow-hidden rounded-md border-l-[3px] px-1 py-0.5 text-[10px] leading-tight ${tone}`}
                        style={{ top, height: h }}
                      >
                        <b className="tabular-nums">{fromMin(i.start)}</b>{" "}
                        <span className="font-medium">{i.r.for_name || (i.r.client?.name ?? "Cliente").split(" ")[0]}</span>
                        {h > 34 && <span className="block truncate text-stone-500">{i.r.service?.name}</span>}
                      </Link>
                    );
                  }
                  if (i.kind === "block")
                    return (
                      <Link
                        key={`b${i.start}`}
                        href={withParam("bloq", `${d.p.id}_${i.b.id}`)}
                        scroll={false}
                        className="absolute inset-x-0.5 overflow-hidden rounded-md bg-[repeating-linear-gradient(45deg,#e7e5e4,#e7e5e4_4px,#f5f5f4_4px,#f5f5f4_8px)] px-1 py-0.5 text-[10px] text-stone-500 dark:bg-[repeating-linear-gradient(45deg,#292524,#292524_4px,#1c1917_4px,#1c1917_8px)]"
                        style={{ top, height: h }}
                      >
                        {i.b.reason === "Horário removido da agenda" ? "Removido" : "Bloqueado"}
                      </Link>
                    );
                  return i.slots.map((s) => (
                    <Link
                      key={`f${s.start}`}
                      href={withParam("livre", `${d.p.id}_${fromMin(s.start)}_${fromMin(s.end)}`)}
                      scroll={false}
                      className="absolute inset-x-0.5 flex items-center justify-center rounded-md border border-dashed border-emerald-300 text-[10px] text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-300"
                      style={{ top: y(s.start) + 5, height: Math.max(12, y(s.end) - y(s.start) - 2) }}
                    >
                      + {fromMin(s.start)}
                    </Link>
                  ));
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="border-t border-stone-100 px-3 py-2 text-[11px] text-stone-500 dark:border-stone-800">
        Verde = atendido · Rosa = marcado · Tracejado = livre · Linha vermelha = agora. Toque num horário para ver as
        ações.
      </p>
    </section>
  );

  // Painel que abre embaixo ao tocar num horário, numa vaga livre ou num bloqueio do quadro
  const closeHref = q.volta === "sem-baixa" && q.baixa ? "/painel/agenda/sem-baixa" : href({});
  const openAppt = q.abrir ? list.find((r) => r.id === q.abrir) : undefined;
  const [livrePro, livreStart, livreEnd] = (q.livre ?? "").split("_");
  const livreDay = livrePro ? proDays.find((d) => d.p.id === livrePro) : undefined;
  const [bloqPro, bloqId] = (q.bloq ?? "").split("_");
  const bloqDay = bloqPro ? proDays.find((d) => d.p.id === bloqPro) : undefined;
  const bloqItem = bloqDay?.items.find((i) => i.kind === "block" && i.b.id === bloqId) as
    | Extract<Item, { kind: "block" }>
    | undefined;
  // Janelinha da baixa (?baixa=id): carrega o atendimento, os serviços acrescentados e a baixa
  let baixaSheet: React.ReactNode = null;
  // veio da lista "Sem baixa": depois de salvar (ou fechar) volta para ela
  const fromPending = q.volta === "sem-baixa";
  if (q.baixa && baixaOn) {
    type T = {
      id: string;
      status: AppointmentStatus;
      price_cents: number;
      extra_of: string | null;
      starts_at: string;
      client: { name: string | null } | null;
      service: { name: string } | null;
    };
    const one = (id: string) =>
      supabase
        .from("appointments")
        .select("id, status, price_cents, extra_of, starts_at, client:clients(name), service:services(name)")
        .eq("id", id)
        .maybeSingle<T>();
    let { data: t } = await one(q.baixa);
    if (t?.extra_of) t = (await one(t.extra_of)).data;
    if (t && t.status !== "cancelled" && t.status !== "no_show") {
      const [{ data: ex }, { data: pay }, { data: access }, { data: pkg }, { data: forRow }] = await Promise.all([
        supabase
          .from("appointments")
          .select("price_cents, service:services(name)")
          .eq("extra_of", t.id)
          .neq("status", "cancelled")
          .order("starts_at")
          .returns<{ price_cents: number; service: { name: string } | null }[]>(),
        supabase.from("appointment_payments").select(PAYMENT_COLUMNS).eq("appointment_id", t.id).maybeSingle<Payment>(),
        supabase
          .rpc("payment_access", { p_appointment: t.id })
          .maybeSingle<{ can_close: boolean; can_fix: boolean; payout_done: boolean }>(),
        supabase.from("package_uses").select("appointment_id").eq("appointment_id", t.id).is("undone_at", null).limit(1),
        supabase.from("appointments").select("for_name").eq("id", t.id).maybeSingle<{ for_name: string | null }>(),
      ]);
      const lines = [
        { name: t.service?.name ?? "Serviço", cents: t.price_cents },
        ...(ex ?? []).map((x) => ({ name: x.service?.name ?? "Serviço", cents: x.price_cents })),
      ];
      const who = clientLabel({ client: { name: t.client?.name ?? null, phone: "" }, for_name: forRow?.for_name ?? null });
      baixaSheet = (
        <BaixaForm
          key={t.id}
          id={t.id}
          returnTo={fromPending ? "/painel/agenda/sem-baixa" : returnTo}
          title={`${who} · ${lines.map((l) => l.name).join(" + ")} · ${formatTime(t.starts_at, tz)}`}
          lines={lines}
          servicesCents={lines.reduce((n, l) => n + l.cents, 0)}
          existing={pay ?? null}
          byPackage={!!pkg?.length}
          canFix={!!access?.can_fix}
          payoutDone={!!access?.payout_done}
          confirmed={t.status === "confirmed"}
        />
      );
    }
  }
  const sheetBody = baixaSheet ?? (openAppt ? (
    <ol>
      <AppointmentRow r={openAppt} {...rowProps} showPro open walkIn={walkInIds.has(openAppt.id)} />
    </ol>
  ) : livreDay && /^\d\d:\d\d$/.test(livreStart ?? "") && /^\d\d:\d\d$/.test(livreEnd ?? "") ? (
    <div className="flex flex-col gap-3">
      <p className="font-semibold">
        Livre às {livreStart} · {livreDay.p.name}
      </p>
      <Link
        href={`/painel/agenda/novo?data=${day}&prof=${livreDay.p.id}&hora=${livreStart}`}
        className="rounded-xl bg-emerald-600 px-4 py-3 text-center text-sm font-semibold text-white"
      >
        + Agendar aqui
      </Link>
      {livreDay.canEditDay && (
        <form action={removeFreeSlot}>
          <input type="hidden" name="professional_id" value={livreDay.p.id} />
          <input type="hidden" name="day" value={day} />
          <input type="hidden" name="start" value={livreStart} />
          <input type="hidden" name="end" value={livreEnd} />
          <input type="hidden" name="return_to" value={returnTo} />
          <button className="w-full rounded-xl border border-stone-300 px-4 py-3 text-sm font-medium text-red-600 dark:border-stone-700">
            ✕ Tirar este horário da agenda
          </button>
        </form>
      )}
    </div>
  ) : bloqItem && bloqDay ? (
    <div className="flex flex-col gap-3">
      <p className="font-semibold">
        {bloqItem.b.reason === "Horário removido da agenda" ? "Horário removido" : "Bloqueado"} ·{" "}
        {fromMin(bloqItem.start)} até {fromMin(Math.min(bloqItem.end, 1439))}
      </p>
      <p className="text-sm text-stone-500">
        {bloqDay.p.name}
        {bloqItem.b.reason && bloqItem.b.reason !== "Horário removido da agenda" ? ` · ${bloqItem.b.reason}` : ""}
      </p>
      {bloqDay.canEditDay && (
        <form action={restoreBlock}>
          <input type="hidden" name="block_id" value={bloqItem.b.id} />
          <input type="hidden" name="return_to" value={returnTo} />
          <button className="w-full rounded-xl border border-stone-300 px-4 py-3 text-sm font-semibold text-brand-700 dark:border-stone-700 dark:text-brand-300">
            ↺ Desfazer e liberar de novo
          </button>
        </form>
      )}
    </div>
  ) : null);
  const sheet = sheetBody && (
    <div className="fixed inset-0 z-40">
      <Link href={closeHref} scroll={false} aria-label="Fechar" className="absolute inset-0 bg-black/40" />
      <div className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto rounded-t-3xl bg-white p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl md:inset-x-auto md:bottom-8 md:left-1/2 md:w-[28rem] md:-translate-x-1/2 md:rounded-3xl dark:bg-stone-900">
        <div className="mb-3 flex items-center justify-between">
          <span className="mx-auto h-1 w-10 rounded-full bg-stone-300 dark:bg-stone-700" aria-hidden />
        </div>
        {sheetBody}
        <Link
          href={closeHref}
          scroll={false}
          className="mt-3 block rounded-xl py-2.5 text-center text-sm font-medium text-stone-500"
        >
          Fechar
        </Link>
      </div>
    </div>
  );

  const lista = (
    <>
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

      // uma pessoa: um horário por linha (padrão) ou manhã e tarde lado a lado
      const rows = shown.flatMap((i): Item[] =>
        i.kind === "free"
          ? i.slots.map((s) => ({ kind: "free" as const, start: s.start, end: s.end, slots: [s] }))
          : [i],
      );
      const isNow = (i: Item) => day === today && i.start <= nowMin && nowMin < i.end;
      const openHref = (i: Item) =>
        i.kind === "appt"
          ? withParam("abrir", i.r.id)
          : i.kind === "block"
            ? withParam("bloq", `${d.p.id}_${i.b.id}`)
            : withParam("livre", `${d.p.id}_${fromMin(i.start)}_${fromMin(i.end)}`);
      const tone = (i: Item) => {
        if (i.kind === "free")
          return "border border-dashed border-emerald-300 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200";
        if (i.kind === "block")
          return "bg-[repeating-linear-gradient(45deg,#f5f5f4,#f5f5f4_5px,#fafaf9_5px,#fafaf9_10px)] text-stone-400 dark:bg-[repeating-linear-gradient(45deg,#292524,#292524_5px,#1c1917_5px,#1c1917_10px)]";
        const past = i.r.status === "completed" || (i.r.status === "confirmed" && i.end <= nowMin);
        return `border-l-4 ${
          i.r.status === "no_show"
            ? "border-amber-500 bg-amber-50 dark:bg-amber-950/50"
            : past
              ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50"
              : "border-fuchsia-500 bg-fuchsia-50 dark:bg-fuchsia-950/40"
        } ${isNow(i) ? "ring-2 ring-red-500" : ""}`;
      };
      const blockLabel = (i: Extract<Item, { kind: "block" }>) =>
        `${i.b.reason === "Horário removido da agenda" ? "Removido" : "Bloqueado"}${
          i.b.reason && i.b.reason !== "Horário removido da agenda" ? ` · ${i.b.reason}` : ""
        }`;
      const header = (
        <div className="px-4 pb-2 pt-3">
          <p className="text-xs text-stone-500">
            {isMe ? (d.worked ? `Seu expediente: ${d.worked}` : "Folga neste dia") : `${d.p.name} · ${info}`}
          </p>
        </div>
      );

      if (modo === "turnos") {
        const split = 13 * 60;
        const half = (title: string, items: Item[]) => (
          <div className="min-w-0">
            <p className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-stone-500">{title}</p>
            {items.length === 0 ? (
              <p className="rounded-xl bg-stone-100 px-2 py-4 text-center text-xs text-stone-500 dark:bg-stone-800">
                Nada neste período
              </p>
            ) : (
              <ol className="flex flex-col gap-1.5">
                {items.map((i) => (
                  <li key={`${i.kind}${i.start}${i.kind === "appt" ? i.r.id : ""}`}>
                    <Link
                      href={openHref(i)}
                      scroll={false}
                      className={`flex min-h-16 flex-col justify-center rounded-xl px-2.5 py-2 ${tone(i)} ${i.kind === "free" ? "items-center" : ""}`}
                    >
                      <span className="text-xs font-bold tabular-nums">{fromMin(i.start)}</span>
                      {i.kind === "appt" ? (
                        <>
                          <span className="truncate text-sm font-semibold">{clientLabel(i.r)}</span>
                          <span className="truncate text-[11px] text-stone-500">{i.r.service?.name}</span>
                        </>
                      ) : i.kind === "block" ? (
                        <span className="truncate text-xs">{blockLabel(i)}</span>
                      ) : (
                        <span className="text-sm">+ Agendar</span>
                      )}
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </div>
        );
        return (
          <section
            key={d.p.id}
            className="overflow-hidden rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900"
          >
            {header}
            {bar}
            {shown.length === 0 ? (
              empty
            ) : (
              <div className="grid grid-cols-2 gap-2 px-3 pb-3">
                {half("Manhã", rows.filter((i) => i.start < split))}
                {half("Tarde", rows.filter((i) => i.start >= split))}
              </div>
            )}
          </section>
        );
      }

      return (
        <section
          key={d.p.id}
          className="overflow-hidden rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900"
        >
          {header}
          {bar}
          {shown.length === 0 ? (
            empty
          ) : (
            <ol className="divide-y divide-stone-100 dark:divide-stone-800">
              {rows.map((i) => (
                <li key={`${i.kind}${i.start}${i.kind === "appt" ? i.r.id : ""}`} className="flex gap-2 py-1.5 pr-3">
                  <span className="w-12 shrink-0 pl-3 pt-2 text-xs tabular-nums text-stone-500">{fromMin(i.start)}</span>
                  <div className={`flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl px-2.5 py-1.5 ${tone(i)}`}>
                    <Link href={openHref(i)} scroll={false} className="min-w-0 flex-1">
                      {i.kind === "appt" ? (
                        <>
                          <span className="block truncate font-semibold">{clientLabel(i.r)}</span>
                          <span className="block truncate text-xs text-stone-500">
                            {i.r.service?.name} · até {fromMin(Math.min(i.end, 1439))}
                            {i.r.semBaixa
                              ? " · sem baixa"
                              : i.r.payment
                                ? " · pago"
                                : i.r.status === "completed"
                              ? " · atendido"
                              : i.r.status === "no_show"
                                ? " · faltou"
                                : confirmedIds.has(i.r.id)
                                  ? " · ✓ confirmou"
                                  : ""}
                          </span>
                          {i.r.status === "confirmed" && i.r.prefs && (
                            <span className="mt-0.5 block">
                              <PrefsBadges p={i.r.prefs} compact />
                            </span>
                          )}
                        </>
                      ) : i.kind === "block" ? (
                        <span className="block text-sm">
                          {blockLabel(i)} · até {fromMin(Math.min(i.end, 1439))}
                        </span>
                      ) : (
                        <span className="block text-sm">Livre</span>
                      )}
                    </Link>
                    {i.kind === "free" && (
                      <Link
                        href={`/painel/agenda/novo?data=${day}&prof=${d.p.id}&hora=${fromMin(i.start)}`}
                        className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        + Agendar
                      </Link>
                    )}
                    {i.kind === "appt" && i.r.client?.phone && (
                      <a
                        href={whatsappLink(
                          i.r.client.phone,
                          `Olá ${i.r.client.name ?? ""}! Passando para lembrar do ${i.r.for_name ? `horário de ${i.r.for_name}` : "seu horário"} de ${i.r.service?.name} no ${reminderDay(day)}, às ${fromMin(i.start)}, no ${salon.name}. Te esperamos!`,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="WhatsApp"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1f9d55] text-white"
                      >
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                          <path d="M4 20l1.3-4A8 8 0 1 1 8.4 19L4 20Zm5-11.5c0 3.5 3 6.5 6.5 6.5l1.5-1.5-2-1-1 1c-1.2-.5-2.5-1.8-3-3l1-1-1-2L9 8.5Z" />
                        </svg>
                      </a>
                    )}
                    {i.kind === "appt" && baixaOn && (i.r.semBaixa || (i.r.status === "confirmed" && !i.r.extraOf)) && (
                      <Link
                        href={baixaHref(i.r.id)}
                        scroll={false}
                        aria-label={i.r.semBaixa ? "Dar baixa no pagamento" : "Marcar como atendido"}
                        title={i.r.semBaixa ? "Sem baixa: registrar o pagamento" : "Atendido"}
                        className={`flex h-9 shrink-0 items-center justify-center rounded-lg border px-2 text-xs font-semibold ${
                          i.r.semBaixa
                            ? "border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
                            : "w-9 border-emerald-300 bg-white text-emerald-700 dark:border-emerald-800 dark:bg-stone-900 dark:text-emerald-300"
                        }`}
                      >
                        {i.r.semBaixa ? "💰" : "✓"}
                      </Link>
                    )}
                    {i.kind === "appt" && !baixaOn && i.r.status === "confirmed" && (
                      <form action={setStatus}>
                        <input type="hidden" name="id" value={i.r.id} />
                        <input type="hidden" name="status" value="completed" />
                        <input type="hidden" name="return_to" value={returnTo} />
                        <button
                          aria-label="Marcar como atendido"
                          title="Atendido"
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-300 bg-white text-emerald-700 dark:border-emerald-800 dark:bg-stone-900 dark:text-emerald-300"
                        >
                          ✓
                        </button>
                      </form>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      );
    })}
    {/* horários de profissionais que não estão na lista (ex.: excluídos) */}
    {timelineList.some((r) => !proIds.includes(r.professional_id) && r.status !== "cancelled") && !prof && (
      <ol className="flex flex-col gap-1.5">
        {timelineList
          .filter((r) => !proIds.includes(r.professional_id) && r.status !== "cancelled")
          .map((r) => (
            <AppointmentRow key={r.id} r={r} {...rowProps} showPro />
          ))}
      </ol>
    )}
  </div>
    </>
  );

  const WD = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const dayTitle = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );
  const segBtn = (on: boolean) =>
    `rounded-lg py-1.5 text-center transition ${
      on ? "bg-white font-semibold text-stone-900 shadow-sm dark:bg-stone-950 dark:text-stone-100" : "text-stone-600 dark:text-stone-400"
    }`;
  const proFirst = prof ? proList.find((p) => p.id === prof)?.name.split(" ")[0] : undefined;
  // Expediente diferente neste dia (exceção): link para mudar e aviso no resumo
  const expedienteHref = `/painel/expediente?data=${day}${(prof || myPro) ? `&prof=${prof || myPro}` : ""}`;
  const hhmmOf = (t: string) => t.slice(0, 5);
  const specialDay = shownPros
    .filter((p) => hasOverride(overrides, p.id, day))
    .map((p) => {
      const t = periodsOn(hours ?? [], overrides, p.id, day)
        .map((x) => `${hhmmOf(x.start_time)}–${hhmmOf(x.end_time)}`)
        .join(" e ");
      return shownPros.length > 1 ? `${p.name.split(" ")[0]} ${t}` : t;
    });

  // Resumo do dia + atalhos (no celular fica em cima; no computador, na coluna da direita)
  const resumo = (
    <section className="rounded-2xl border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900">
      <div className="mb-2 px-1">
        <p className="font-display text-lg font-semibold leading-tight first-letter:uppercase">{dayTitle}</p>
        <p className="text-xs text-stone-500">
          {isMe ? "Minha agenda" : proFirst ? `Agenda de ${proFirst}` : "Salão todo"}
          {day === today ? " · hoje" : ""}
        </p>
      </div>
      <div className={`grid gap-2 ${showMoney ? "grid-cols-[1fr_1fr_1.35fr]" : "grid-cols-2"}`}>
        <SumStat label="Ocupados" value={String(active.length)} />
        <SumStat label="Livres" value={String(totalFree)} />
        {showMoney && <SumStat label="Previsto" value={formatPrice(expected)} />}
      </div>
      {pendingShown.length > 0 && (
        <Link
          href="/painel/agenda/sem-baixa"
          className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <span>
            💰 <b>{pendingShown.length}</b> {pendingShown.length === 1 ? "atendimento sem baixa" : "atendimentos sem baixa"}
            {pendingShown.some((x) => dayKey(x.starts_at, tz) !== today) ? " (inclui dias anteriores)" : ""}
          </span>
          <span className="shrink-0 font-semibold">Ver ›</span>
        </Link>
      )}
      {specialDay.length > 0 && (
        <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          🕒 Expediente especial neste dia: {specialDay.join(" · ")}
        </p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs font-medium">
        {[
          { href: encaixeHref, icon: "⚡", label: "Encaixe", title: "Lançar um cliente atendido sem horário marcado" },
          { href: "/painel/ausencias", icon: "⛔", label: "Ausências", title: "Folgas, férias e bloqueios" },
          {
            href: expedienteHref,
            icon: "🕒",
            label: "Mudar expediente do dia",
            title: "Trabalhar em outro horário só neste dia, sem mudar a semana",
          },
          {
            href: livresHref(1),
            icon: "📣",
            label: "Divulgar livres",
            title: "Lista de horários livres para enviar a clientes",
          },
        ].map((a) => (
          <Link
            key={a.label}
            href={a.href}
            title={a.title}
            className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border border-brand-300 bg-white px-1 py-2 text-center font-semibold text-brand-800 shadow-sm transition hover:bg-brand-50 active:scale-95 dark:border-brand-700 dark:bg-stone-900 dark:text-brand-200 dark:hover:bg-brand-950"
          >
            <span aria-hidden className="text-base leading-none">
              {a.icon}
            </span>
            <span className="leading-tight">{a.label}</span>
          </Link>
        ))}
      </div>
    </section>
  );

  // Barra dos horários: filtro (todas, livres, ocupadas) e jeito de ver, numa linha só
  const modos = pessoa ? (["linhas", "turnos"] as const) : (["lista", "quadro"] as const);
  const modoLabel = { lista: "☰ Lista", quadro: "▦ Quadro do dia", linhas: "☰ Um por linha", turnos: "◫ Manhã e tarde" } as const;
  const modoTitle = {
    lista: "Um cartão por profissional",
    quadro: "Quadro do dia, uma coluna por profissional",
    linhas: "Um horário por linha",
    turnos: "Manhã e tarde lado a lado",
  } as const;
  const barra = (
    <div className="flex flex-col gap-2 sm:flex-row">
      {modo !== "quadro" ? (
        <div className="grid flex-1 grid-cols-3 gap-1 rounded-xl bg-stone-200/70 p-1 text-sm dark:bg-stone-800">
          {(["todas", "livres", "ocupadas"] as const).map((v) => (
            <Link key={v} href={href({ ver: v })} replace scroll={false} className={segBtn(v === ver)}>
              {v === "todas" ? "Todas" : v === "livres" ? "Livres" : "Ocupadas"}
            </Link>
          ))}
        </div>
      ) : (
        <p className="flex flex-1 items-center px-1 text-xs text-stone-500">Toque num horário para ver as ações.</p>
      )}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-200/70 p-1 text-sm sm:shrink-0 dark:bg-stone-800">
        {modos.map((m) => (
          <Link
            key={m}
            href={href({ modo: m })}
            replace
            scroll={false}
            title={modoTitle[m]}
            className={`${segBtn(m === modo)} whitespace-nowrap px-2.5`}
          >
            {modoLabel[m]}
          </Link>
        ))}
      </div>
    </div>
  );
  const horarios = (
    <div className="flex min-w-0 flex-col gap-3">
      {barra}
      {ver === "livres" && modo !== "quadro" && shareFree}
      {modo === "quadro" ? board : lista}
    </div>
  );

  return (
    <main className={`mx-auto flex w-full flex-col gap-4 ${view === "dia" && modo !== "quadro" ? "max-w-3xl lg:max-w-6xl" : "max-w-3xl"}`}>
      {!onlyMine && <RememberView value={prof || "todos"} />}
      {view === "dia" && <RememberView name={modoCookie} value={modo} />}
      {/* Topo: título e ação principal */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="font-display text-3xl font-semibold">Agenda</h1>
        <div className="flex gap-2">
          {view !== "dia" && (
            <>
              <Link
                href="/painel/ausencias"
                className="hidden rounded-xl border border-stone-300 px-3 py-2 text-sm font-medium sm:block dark:border-stone-700"
              >
                Ausências
              </Link>
              <Link
                href={encaixeHref}
                className="hidden rounded-xl border border-stone-300 px-3 py-2 text-sm font-medium sm:block dark:border-stone-700"
              >
                ⚡ Encaixe
              </Link>
            </>
          )}
          <Link
            href={`/painel/agenda/novo?data=${day}${prof && !onlyMine ? `&prof=${prof}` : ""}`}
            className="whitespace-nowrap rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white dark:bg-brand-300 dark:text-stone-950"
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
              : q.ok === "editado"
                ? "Agendamento alterado."
                : q.ok === "encaixe"
                  ? "Encaixe lançado. Ele já conta no dia e na comissão."
                  : q.ok === "encaixe_apagado"
                    ? "Encaixe apagado."
                    : q.ok === "servico_extra"
                      ? "Serviço acrescentado. Ele já conta no valor e na comissão."
                      : q.ok === "servico_tirado"
                        ? "Serviço acrescentado foi tirado."
                        : q.ok === "baixa"
                          ? "Baixa registrada. Para corrigir, toque em \u201cPago\u201d no horário."
                          : q.ok === "baixa_desfeita"
                            ? "Baixa desfeita. O atendimento voltou para \u201csem baixa\u201d."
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
                      const off = !n && !periodsOn(hours ?? [], overrides, p.id, d).length;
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

          {modo === "quadro" ? (
            <>
              {resumo}
              {avisosQuadro}
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-200/70 p-1 text-center text-sm dark:bg-stone-800">
                {(["lista", "quadro"] as const).map((m) => (
                  <Link key={m} href={href({ modo: m })} replace scroll={false} className={segBtn(m === modo)}>
                    {m === "lista" ? "☰ Lista" : "▦ Quadro do dia"}
                  </Link>
                ))}
              </div>
              {board}
            </>
          ) : (
            <>
              {/* Celular: resumo, abas e o conteúdo da aba */}
              <div className="flex flex-col gap-4 lg:hidden">
                {resumo}
                <nav
                  aria-label="Partes do dia"
                  className="grid grid-cols-4 gap-1 rounded-xl bg-stone-200/60 p-1 text-sm dark:bg-stone-800/60"
                >
                  {[{ id: "horarios" as const, label: "Horários", n: 0 }, ...extras].map((t) => (
                    <Link
                      key={t.id}
                      href={href({ aba: t.id })}
                      replace
                      scroll={false}
                      aria-current={aba === t.id ? "page" : undefined}
                      className={`${segBtn(aba === t.id)} flex min-w-0 flex-col items-center px-0.5 py-1.5 leading-tight`}
                    >
                      <span className="max-w-full truncate text-[13px]">{t.label}</span>
                      {t.id !== "horarios" && (
                        <span
                          className={`mt-0.5 min-w-5 rounded-full px-1.5 text-[11px] tabular-nums ${
                            t.n ? "bg-brand-500 font-semibold text-white" : "text-stone-400"
                          }`}
                        >
                          {t.n}
                        </span>
                      )}
                      {t.id === "horarios" && (
                        <span className="mt-0.5 text-[11px] tabular-nums text-stone-400">{active.length - walkIns.length}</span>
                      )}
                    </Link>
                  ))}
                </nav>
                {aba === "horarios" || !extras.some((e) => e.id === aba) ? horarios : extras.filter((e) => e.id === aba).map(extraCard)}
              </div>

              {/* Computador: horários à esquerda, resumo e o resto do dia à direita */}
              <div className="hidden gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
                {horarios}
                <aside className="flex flex-col gap-4">
                  {resumo}
                  {extras.map(extraCard)}
                </aside>
              </div>
            </>
          )}
        </>
      )}

      {sheet}

      {/* Semana e mês: vagas liberadas por clientes continuam à vista */}
      {view !== "dia" && liberadasBody && (
        <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
          {liberadasBody}
        </section>
      )}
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
  open = false,
  walkIn = false,
  canAddService = false,
  baixaOn = false,
}: {
  /** O salão já controla a baixa do pagamento (SQL rodado). */
  baixaOn?: boolean;
  open?: boolean;
  /** Pode acrescentar serviço no atendimento (dono ou permissão liberada). */
  canAddService?: boolean;
  /** Encaixe: atendido sem horário. Não volta para "marcado" nem muda de horário. */
  walkIn?: boolean;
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
  const baixaHref = `${returnTo}${returnTo.includes("?") ? "&" : "?"}baixa=${r.id}`;
  const label = clientLabel(r);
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
    <li className="list-none">
      <details
        open={open}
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
              {label}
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
          {r.semBaixa ? (
            <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              Sem baixa
            </span>
          ) : (
            r.status !== "confirmed" && (
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${st.pill}`}>
                {r.payment ? "Pago" : st.label}
              </span>
            )
          )}
          <span className="text-stone-400 transition group-open:rotate-90" aria-hidden>
            ›
          </span>
        </summary>
        <div className="flex flex-col gap-3 border-t border-stone-100 bg-stone-50 px-4 py-3 dark:border-stone-800 dark:bg-stone-950/40">
          <p className="text-xs text-stone-500">
            {r.professional?.name}
            {showMoney ? ` · ${formatPrice(r.price_cents)}` : ""}
            {r.extraOf
              ? " · serviço acrescentado (horário estendido)"
              : walkIn
                ? " · encaixe (sem horário)"
                : r.source === "salon"
                  ? " · marcado no salão"
                  : " · marcado pelo cliente"}
            {showMoney && r.extras?.length
              ? ` (${r.extras.map((x) => `+ ${x.name} ${formatPrice(x.price_cents)}`).join(", ")}, no mesmo horário)`
              : ""}
            {r.notes ? ` · Obs.: ${r.notes}` : ""}
          </p>
          <PrefsBadges p={r.prefs} />
          <div className="flex flex-wrap gap-2">
            {r.client?.phone && (
              <a
                href={whatsappLink(
                  r.client.phone,
                  `Olá ${name}! Passando para lembrar do ${r.for_name ? `horário de ${r.for_name}` : "seu horário"} de ${r.service?.name} no ${reminderDay(dayKey(r.starts_at, tz))}, às ${formatTime(r.starts_at, tz)}, no ${salonName}. Te esperamos!`,
                )}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg bg-[#1f9d55] px-3 py-1.5 text-xs font-semibold text-white"
              >
                WhatsApp
              </a>
            )}
            {r.status === "confirmed" && !r.extraOf && (
              <>
                {baixaOn ? (
                  <Link
                    href={baixaHref}
                    scroll={false}
                    className="rounded-lg border border-emerald-400 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:border-emerald-700 dark:bg-stone-900 dark:text-emerald-300"
                  >
                    ✓ Atendido
                  </Link>
                ) : (
                  action("completed", "✓ Atendido", "text-emerald-700 dark:text-emerald-300")
                )}
                {action("no_show", "Faltou")}
                {action("cancelled", "Desmarcar", "text-red-600")}
              </>
            )}
            {baixaOn && r.status === "completed" && !r.extraOf && (
              <Link
                href={baixaHref}
                scroll={false}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  r.payment
                    ? "border border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                    : "bg-amber-500 text-white"
                }`}
              >
                {r.payment ? paidLabel(r.payment) : "💰 Dar baixa"}
              </Link>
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
            {!walkIn && !r.extraOf && (r.status === "completed" || r.status === "no_show") && action("confirmed", "Desfazer")}
            {walkIn && !r.extraOf && (
              <form action={removeWalkIn}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="return_to" value={returnTo} />
                <button className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-red-600 dark:border-stone-700 dark:bg-stone-900">
                  Apagar encaixe
                </button>
              </form>
            )}
            {canAddService && r.status !== "cancelled" && (
              <Link
                href={`/painel/agenda/servico/${r.extraOf ?? r.id}?volta=${encodeURIComponent(returnTo)}`}
                className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium dark:border-stone-700 dark:bg-stone-900"
              >
                {r.extraOf ? "Serviços acrescentados" : "+ Serviço"}
              </Link>
            )}
            {!walkIn && !r.extraOf && r.status !== "cancelled" && (
              <Link
                href={`/painel/agenda/editar/${r.id}?volta=${encodeURIComponent(returnTo)}`}
                className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium dark:border-stone-700 dark:bg-stone-900"
              >
                ✎ Editar
              </Link>
            )}
          </div>
        </div>
      </details>
    </li>
  );
}
