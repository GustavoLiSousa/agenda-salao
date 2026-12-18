import Link from "next/link";
import { cookies, headers } from "next/headers";
import { BrandMark } from "@/components/brand-mark";
import { DayStrip } from "@/components/day-strip";
import { RememberView } from "@/components/remember-view";
import { ShareLink } from "@/components/share-link";
import { AssistantLink } from "@/components/assistant-link";
import { assistantConfigured, salonHasAssistant } from "@/lib/assistant";
import { SalonCover, SalonLogo } from "@/components/salon-brand";
import { Avatar, Card } from "@/components/ui";
import { birthdayMessage, comeBackMessage, daysSince, leadStatus, type ClientStats } from "@/lib/clients";
import { formatPrice, whatsappLink } from "@/lib/format";
import { loadPending } from "@/lib/caixa";
import { can } from "@/lib/permissions";
import { PREFS_COLUMNS, PrefsBadges, type ClientPrefs } from "@/lib/preferences";
import { hasFeature } from "@/lib/plans";
import { getSalonPlan, requireSalon } from "@/lib/session";
import { addDays, dayKey, formatTime, isValidDay, todayIn, zonedToDate } from "@/lib/time";
import type { AppointmentStatus } from "@/lib/types";

export const metadata = { title: "Início | Agenda Inteligente" };

type Appt = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  price_cents: number;
  professional_id: string;
  client_id: string | null;
  client: { name: string | null; phone: string } | null;
  service: { name: string } | null;
  professional: { name: string } | null;
  /** pai marcou para o filho: para quem é o horário */
  for_name?: string | null;
};

const apptLabel = (r: Appt) => {
  const owner = r.client?.name?.trim() || "Cliente";
  return r.for_name ? `${r.for_name} (de ${owner.split(/\s+/)[0]})` : owner;
};

type MonthRow = {
  status: AppointmentStatus;
  price_cents: number;
  ends_at: string;
  professional_id: string;
  service: { name: string } | null;
  professional: { name: string } | null;
};

const STATUS: Record<AppointmentStatus, { label: string; dot: string }> = {
  confirmed: { label: "Confirmado", dot: "bg-brand-400" },
  completed: { label: "Atendido", dot: "bg-emerald-500" },
  no_show: { label: "Faltou", dot: "bg-amber-500" },
  cancelled: { label: "Desmarcado", dot: "bg-stone-300 dark:bg-stone-600" },
};

type Tab = "agenda" | "desempenho" | "clientes";
const TABS: { id: Tab; label: string }[] = [
  { id: "agenda", label: "Agenda" },
  { id: "desempenho", label: "Desempenho" },
  { id: "clientes", label: "Clientes" },
];

const longDay = (d: string) =>
  new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${d}T12:00:00Z`),
  );

export default async function PainelPage({
  searchParams,
}: {
  searchParams: Promise<{ dia?: string; ver?: string; aba?: string }>;
}) {
  const { dia, ver: verParam, aba } = await searchParams;
  const { supabase, user, membership } = await requireSalon();
  const salon = membership.salon;
  const plan = await getSalonPlan(salon.id);
  const tz = salon.timezone;
  const owner = membership.role === "owner";
  // link do atendimento passo a passo: sempre para o dono; a IA é extra, se o plano tiver
  const assistantAi = owner && assistantConfigured() && (await salonHasAssistant(supabase, salon.id));
  // Funcionário sem permissão vê só a própria agenda e não vê valores.
  const onlyMine = !can(membership, "agenda_equipe");
  const myPro = membership.professional_id;
  const showMoney = can(membership, "faturamento");
  const today = todayIn(tz);
  const day = isValidDay(dia) ? dia : today;
  const tab: Tab = TABS.some((t) => t.id === aba) ? (aba as Tab) : "agenda";
  // Faixa de dias: começa hoje, ou no dia escolhido se ele estiver fora das próximas 2 semanas
  const stripStart = day >= today && day < addDays(today, 14) ? today : day;
  const monthStart = `${today.slice(0, 7)}-01`;
  const iso = (d: string) => zonedToDate(d, "00:00", tz).toISOString();
  const nowIso = new Date().toISOString();

  // De quem ver: salão todo, o próprio dono (se ele atende) ou um profissional.
  const { data: pros } = onlyMine
    ? { data: [] }
    : await supabase
        .from("professionals")
        .select("id, name, photo_url")
        .eq("salon_id", salon.id)
        .eq("active", true)
        .order("sort_order")
        .order("name")
        .returns<{ id: string; name: string; photo_url: string | null }[]>();
  const proList = pros ?? [];
  const wanted = verParam ?? (await cookies()).get("painel_ver")?.value ?? "todos";
  const ver = proList.some((p) => p.id === wanted) ? wanted : "todos";
  const filterPro = onlyMine ? (myPro ?? "00000000-0000-0000-0000-000000000000") : ver === "todos" ? null : ver;
  const mine: Record<string, string> = filterPro ? { professional_id: filterPro } : {};
  const viewedPro = filterPro && !onlyMine ? proList.find((p) => p.id === filterPro) : undefined;
  const isMe = onlyMine || (!!myPro && filterPro === myPro);
  const grouped = !filterPro;

  const href = (o: { dia?: string; ver?: string; aba?: Tab }) => {
    const q = new URLSearchParams();
    const d = o.dia ?? day;
    if (d !== today) q.set("dia", d);
    if (!onlyMine) q.set("ver", o.ver ?? ver);
    const t = o.aba ?? tab;
    if (t !== "agenda") q.set("aba", t);
    const qs = q.toString();
    return qs ? `/painel?${qs}` : "/painel";
  };

  const [{ data: dayRows }, { data: nextDays }, { data: monthRows }, { data: todayRows }] = await Promise.all([
    supabase
      .from("appointments")
      .select(
        "id, starts_at, ends_at, status, price_cents, professional_id, client_id, client:clients(name, phone), service:services(name), professional:professionals(name)",
      )
      .eq("salon_id", salon.id)
      .gte("starts_at", iso(day))
      .lt("starts_at", iso(addDays(day, 1)))
      .match(mine)
      .order("starts_at")
      .returns<Appt[]>(),
    supabase
      .from("appointments")
      .select("starts_at, professional_id")
      .eq("salon_id", salon.id)
      .neq("status", "cancelled")
      .gte("starts_at", iso(stripStart))
      .lt("starts_at", iso(addDays(stripStart, 14)))
      .match(mine)
      .returns<{ starts_at: string }[]>(),
    supabase
      .from("appointments")
      .select("status, price_cents, ends_at, professional_id, service:services(name), professional:professionals(name)")
      .eq("salon_id", salon.id)
      .gte("starts_at", iso(monthStart))
      .lt("starts_at", iso(addDays(today, 1)))
      .match(mine)
      .returns<MonthRow[]>(),
    supabase
      .from("appointments")
      .select("status, price_cents, ends_at")
      .eq("salon_id", salon.id)
      .gte("starts_at", iso(today))
      .lt("starts_at", iso(addDays(today, 1)))
      .match(mine)
      .returns<{ status: AppointmentStatus; price_cents: number; ends_at: string }[]>(),
  ]);

  const [
    { data: stats },
    { count: packageRequests },
    { count: joinRequests },
    { count: freedCount },
    { count: lowStock },
    setupCounts,
  ] = await Promise.all([
    supabase.from("client_stats").select("*").eq("salon_id", salon.id).returns<ClientStats[]>(),
    can(membership, "pacotes")
      ? supabase
          .from("package_requests")
          .select("id", { count: "exact", head: true })
          .eq("salon_id", salon.id)
          .eq("status", "pending")
      : Promise.resolve({ count: 0 }),
    owner
      ? supabase
          .from("salon_join_requests")
          .select("id", { count: "exact", head: true })
          .eq("salon_id", salon.id)
          .eq("status", "pending")
      : Promise.resolve({ count: 0 }),
    supabase
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("salon_id", salon.id)
      .eq("status", "cancelled")
      .gt("starts_at", nowIso)
      .gt("cancelled_at", new Date(Date.now() - 72 * 3_600_000).toISOString())
      .match(mine),
    can(membership, "estoque")
      ? supabase
          .from("products")
          .select("id", { count: "exact", head: true })
          .eq("salon_id", salon.id)
          .eq("low", true)
      : Promise.resolve({ count: 0 }),
    owner
      ? Promise.all([
          supabase
            .from("services")
            .select("id", { count: "exact", head: true })
            .eq("salon_id", salon.id)
            .is("archived_at", null),
          supabase
            .from("professionals")
            .select("id", { count: "exact", head: true })
            .eq("salon_id", salon.id)
            .is("archived_at", null),
        ])
      : null,
  ]);

  // Resumo de hoje (para o topo)
  const todayList = (todayRows ?? []).filter((r) => r.status !== "cancelled");
  const todayDone = todayList.filter(
    (r) => r.status === "completed" || (r.status === "confirmed" && r.ends_at < nowIso),
  ).length;
  const todayExpected = todayList.filter((r) => r.status !== "no_show").reduce((s, r) => s + r.price_cents, 0);

  // Dia escolhido
  const list = dayRows ?? [];
  // para quem é o horário (coluna nova: sem o SQL, só não mostra)
  if (list.length) {
    const { data: forRows } = await supabase
      .from("appointments")
      .select("id, for_name")
      .in(
        "id",
        list.map((r) => r.id),
      )
      .not("for_name", "is", null)
      .returns<{ id: string; for_name: string }[]>();
    const forName = new Map((forRows ?? []).map((f) => [f.id, f.for_name]));
    for (const r of list) r.for_name = forName.get(r.id) ?? null;
  }
  const active = list.filter((r) => r.status !== "cancelled");
  const expected = active.filter((r) => r.status !== "no_show").reduce((s, r) => s + r.price_cents, 0);
  const next = day === today ? list.find((r) => r.status === "confirmed" && r.starts_at > nowIso) : undefined;
  // preferências de todos os clientes do dia (café, conversa, alergias...) para aparecer no cartão de cada horário
  const dayClientIds = [...new Set(list.map((r) => r.client_id).filter((x): x is string => !!x))];
  const { data: prefRows } = dayClientIds.length && hasFeature(plan, "preferencias_cliente")
    ? await supabase
        .from("clients")
        .select(`id, ${PREFS_COLUMNS}`)
        .in("id", dayClientIds)
        .returns<(ClientPrefs & { id: string })[]>()
    : { data: [] };
  const prefsById = new Map((prefRows ?? []).map((p) => [p.id, p]));
  const nextPrefs = next?.client_id ? (prefsById.get(next.client_id) ?? null) : null;
  const counts: Record<string, number> = {};
  for (const r of nextDays ?? []) {
    const k = dayKey(r.starts_at, tz);
    counts[k] = (counts[k] ?? 0) + 1;
  }
  const byPro = new Map<string, { name: string; items: Appt[] }>();
  for (const r of list) {
    const g = byPro.get(r.professional_id) ?? { name: r.professional?.name ?? "", items: [] };
    g.items.push(r);
    byPro.set(r.professional_id, g);
  }

  // Produção do mês: o que foi feito e por quem
  const done = (monthRows ?? []).filter(
    (r) => r.status === "completed" || (r.status === "confirmed" && r.ends_at < nowIso),
  );
  const monthRevenue = done.reduce((s, r) => s + r.price_cents, 0);
  const byService = new Map<string, number>();
  for (const r of done)
    byService.set(r.service?.name ?? "Serviço", (byService.get(r.service?.name ?? "Serviço") ?? 0) + 1);
  const team = new Map<string, { id: string; name: string; count: number; cents: number }>();
  for (const r of done) {
    const t = team.get(r.professional_id) ?? {
      id: r.professional_id,
      name: r.professional?.name ?? "",
      count: 0,
      cents: 0,
    };
    t.count += 1;
    t.cents += r.price_cents;
    team.set(r.professional_id, t);
  }
  const teamList = [...team.values()].sort((a, b) => b.count - a.count);
  const topServices = [...byService.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(
    new Date(`${monthStart}T12:00:00Z`),
  );

  // Clientes
  const clients = stats ?? [];
  const comeBack = clients
    .filter((c) => {
      const st = leadStatus(c, salon.inactive_after_days);
      return st === "sumido" || st === "vencendo";
    })
    .sort((a, b) => (daysSince(b.last_visit_at) ?? 0) - (daysSince(a.last_visit_at) ?? 0));
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i).slice(5));
  const birthdays = clients
    .filter((c) => c.birthday && week.includes(c.birthday.slice(5)))
    .sort((a, b) => week.indexOf(a.birthday!.slice(5)) - week.indexOf(b.birthday!.slice(5)));

  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  // Atendimentos sem baixa: os de dias anteriores ficam em destaque no topo
  const pending = onlyMine && !myPro ? [] : await loadPending(supabase, salon.id, onlyMine);
  const pendingOld = pending.filter((r) => dayKey(r.starts_at, tz) < today);
  const pendingToday = pending.length - pendingOld.length;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const bookingLink = `${proto}://${host}/${salon.slug}`;

  const firstName = (user.user_metadata?.full_name as string | undefined)?.split(" ")[0];
  const setup = setupCounts
    ? [
        { done: (setupCounts[0].count ?? 0) > 0, label: "Cadastrar os serviços", href: "/painel/servicos" },
        {
          done: (setupCounts[1].count ?? 0) > 0,
          label: "Cadastrar a equipe e os horários",
          href: "/painel/profissionais",
        },
        { done: !!salon.whatsapp, label: "Colocar WhatsApp, endereço e fotos", href: "/painel/configuracoes" },
      ]
    : [];
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(new Date()),
  );
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const dayLabel = day === today ? "Hoje" : day === addDays(today, 1) ? "Amanhã" : longDay(day);
  const whoLabel = isMe ? "só os seus" : viewedPro ? `agenda de ${viewedPro.name.split(" ")[0]}` : "salão todo";
  const proFirst = viewedPro?.name.split(" ")[0];

  const notices = [
    pendingToday > 0 && (
      <Notify key="baixa" href="/painel/agenda/sem-baixa" n={pendingToday}>
        {pendingToday === 1 ? "atendimento de hoje sem baixa" : "atendimentos de hoje sem baixa"}
      </Notify>
    ),
    isAdmin && <Notify key="adm" href="/admin/convites">🎟️ Convites para novos salões</Notify>,
    (joinRequests ?? 0) > 0 && (
      <Notify key="join" href="/painel/profissionais#pedidos" n={joinRequests ?? 0}>
        {joinRequests === 1 ? "pedido para entrar na equipe" : "pedidos para entrar na equipe"}
      </Notify>
    ),
    (packageRequests ?? 0) > 0 && hasFeature(plan, "pacotes") && (
      <Notify key="pkg" href="/painel/pacotes#pedidos" n={packageRequests ?? 0}>
        {packageRequests === 1 ? "pedido de pacote" : "pedidos de pacote"}
      </Notify>
    ),
    (freedCount ?? 0) > 0 && (
      <Notify key="freed" href="/painel/agenda/livres" n={freedCount ?? 0}>
        {freedCount === 1 ? "vaga liberada para divulgar" : "vagas liberadas para divulgar"}
      </Notify>
    ),
    (lowStock ?? 0) > 0 && hasFeature(plan, "estoque") && (
      <Notify key="stock" href="/painel/estoque?f=acabando" n={lowStock ?? 0}>
        {lowStock === 1 ? "produto acabando" : "produtos acabando"}
      </Notify>
    ),
  ].filter(Boolean);

  const row = (r: Appt) => {
    const p = r.client_id ? prefsById.get(r.client_id) : null;
    const off = r.status === "cancelled";
    const past = r.status !== "confirmed" || r.ends_at < nowIso;
    return (
      <li key={r.id} className={`flex items-center gap-3 py-2 ${off ? "opacity-45" : ""}`}>
        <div className="w-12 shrink-0 text-center">
          <p
            className={`font-display text-base font-semibold tabular-nums leading-none ${past ? "text-stone-400" : ""}`}
          >
            {formatTime(r.starts_at, tz)}
          </p>
          <p className="mt-1 text-[10px] tabular-nums text-stone-400">{formatTime(r.ends_at, tz)}</p>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS[r.status].dot}`} />
            <p className={`truncate text-sm font-semibold ${off ? "line-through" : ""}`}>
              {apptLabel(r)}
            </p>
            {r.status !== "confirmed" && (
              <span className="ml-auto shrink-0 text-[11px] text-stone-500">{STATUS[r.status].label}</span>
            )}
          </div>
          <p className="truncate pl-4 text-xs text-stone-500">{r.service?.name}</p>
          {p && (
            <div className="mt-1 pl-4">
              <PrefsBadges p={p} compact />
            </div>
          )}
        </div>
      </li>
    );
  };

  return (
    <main className="flex flex-col gap-4">
      {!onlyMine && <RememberView value={ver} />}

      {/* De quem ver */}
      {!onlyMine && proList.length > 1 && (
        <nav aria-label="De quem ver" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          <WhoChip href={href({ ver: "todos" })} on={ver === "todos"} label="Salão todo" star />
          {myPro && proList.some((p) => p.id === myPro) && (
            <WhoChip
              href={href({ ver: myPro })}
              on={ver === myPro}
              label="Eu"
              name={proList.find((p) => p.id === myPro)!.name}
              src={proList.find((p) => p.id === myPro)!.photo_url}
            />
          )}
          {proList
            .filter((p) => p.id !== myPro)
            .map((p) => (
              <WhoChip
                key={p.id}
                href={href({ ver: p.id })}
                on={ver === p.id}
                label={p.name.split(" ")[0]}
                name={p.name}
                src={p.photo_url}
              />
            ))}
        </nav>
      )}

      {/* Abertura com a capa do salão e o resumo de hoje */}
      <section className="relative isolate overflow-hidden rounded-3xl px-5 pb-5 pt-5 text-white sm:px-7">
        <SalonCover salon={salon} />
        <div className="flex items-center gap-3">
          <SalonLogo salon={salon} className="h-11 w-11 ring-2 ring-white/50 shadow-lg" />
          <div className="min-w-0">
            <h1 className="truncate font-display text-2xl font-semibold drop-shadow">
              {greeting}
              {firstName ? `, ${firstName}` : ""}
            </h1>
            <p className="truncate text-xs text-white/75 first-letter:uppercase">
              {longDay(today)} · {whoLabel}
            </p>
          </div>
        </div>
        <div className={`mt-4 grid gap-2 ${showMoney ? "grid-cols-[1fr_1fr_1.35fr]" : "grid-cols-2"}`}>
          <HeroStat label="Horários hoje" value={String(todayList.length)} />
          <HeroStat label="Já atendidos" value={String(todayDone)} />
          {showMoney && <HeroStat label="Previsto hoje" value={formatPrice(todayExpected)} />}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Link
            href={`/painel/agenda/novo?data=${day}${filterPro && (onlyMine ? myPro : true) ? `&prof=${filterPro}` : ""}`}
            className="rounded-xl bg-[linear-gradient(110deg,#c026d3,#f43f5e_60%,#fb923c)] px-4 py-2.5 text-center text-sm font-semibold text-white shadow-lg shadow-fuchsia-900/40"
          >
            + Agendar
          </Link>
          <Link
            href={`/painel/agenda?data=${day}`}
            className="rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-center text-sm font-medium text-white backdrop-blur hover:bg-white/20"
          >
            Abrir agenda
          </Link>
        </div>
      </section>

      {/* Ficou sem baixa em dias anteriores */}
      {pendingOld.length > 0 && (
        <Link
          href="/painel/agenda/sem-baixa"
          className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <span aria-hidden className="text-xl leading-none">
            💰
          </span>
          <span className="min-w-0 flex-1">
            <b>
              {pendingOld.length} {pendingOld.length === 1 ? "atendimento" : "atendimentos"} de dias anteriores sem baixa
            </b>
            <span className="block text-xs opacity-80">Registre o pagamento para o caixa e a comissão fecharem certo.</span>
          </span>
          <span className="shrink-0 font-semibold">Fechar ›</span>
        </Link>
      )}

      {/* Avisos que pedem ação */}
      {notices.length > 0 && <div className="flex flex-wrap gap-2">{notices}</div>}

      {setup.some((s) => !s.done) && (
        <Card className="border-brand-200 bg-brand-50/60 dark:border-brand-900 dark:bg-brand-950/40">
          <h2 className="font-display text-lg font-semibold">Deixe o salão pronto</h2>
          <ul className="mt-2 flex flex-col gap-1.5 text-sm">
            {setup.map((s) => (
              <li key={s.label}>
                <Link href={s.href} className="flex items-center gap-2">
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${s.done ? "bg-emerald-600 text-white" : "border border-stone-400"}`}
                  >
                    {s.done ? "✓" : ""}
                  </span>
                  <span className={s.done ? "text-stone-400 line-through" : ""}>{s.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Abas */}
      <nav aria-label="Seções do início" className="grid grid-cols-3 rounded-xl bg-stone-200/60 p-1 dark:bg-stone-800/60">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={href({ aba: t.id })}
            replace
            scroll={false}
            aria-current={tab === t.id ? "page" : undefined}
            className={`rounded-lg py-2 text-center text-sm transition ${
              tab === t.id
                ? "bg-white font-semibold text-stone-900 shadow-sm dark:bg-stone-950 dark:text-stone-100"
                : "text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "agenda" && (
        <div className="flex min-w-0 flex-col gap-4">
          <DayStrip
            start={stripStart}
            selected={day}
            today={today}
            counts={counts}
            href={(d) => href({ dia: d })}
          />

          <Card className="p-0">
            <div className="flex items-center justify-between gap-2 px-4 pt-3 sm:px-5">
              <div className="min-w-0">
                <h2 className="truncate font-display text-lg font-semibold first-letter:uppercase">
                  {isMe ? "Minha agenda" : proFirst ? `Agenda de ${proFirst}` : "Agenda"} · {dayLabel}
                </h2>
                <p className="text-xs text-stone-500">
                  {active.length} horário{active.length === 1 ? "" : "s"}
                  {showMoney && active.length > 0 ? ` · ${formatPrice(expected)} previsto` : ""}
                </p>
              </div>
            </div>

            {next && (
              <div className="mx-4 mt-3 flex items-center gap-3 rounded-2xl border border-brand-200 bg-brand-50/50 p-2.5 sm:mx-5 dark:border-brand-900 dark:bg-brand-950/30">
                <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-stone-950 text-brand-200">
                  <span className="text-[9px] uppercase tracking-wider opacity-70">próximo</span>
                  <span className="text-sm font-semibold">{formatTime(next.starts_at, tz)}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{apptLabel(next)}</p>
                  <p className="truncate text-xs text-stone-500">
                    {next.service?.name}
                    {grouped ? ` com ${next.professional?.name}` : ""}
                  </p>
                  <div className="mt-1">
                    <PrefsBadges p={nextPrefs} />
                  </div>
                </div>
                {next.client?.phone && (
                  <a
                    href={whatsappLink(
                      next.client.phone,
                      `Olá ${next.client.name ?? ""}! Passando para lembrar do seu horário hoje às ${formatTime(next.starts_at, tz)} no ${salon.name}. Te esperamos!`,
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 rounded-xl bg-[#1f9d55] px-3 py-2 text-xs font-semibold text-white"
                  >
                    Lembrar
                  </a>
                )}
              </div>
            )}

            {list.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <BrandMark className="h-10 w-10 opacity-40" />
                <p className="text-sm text-stone-500">
                  Nenhum horário marcado {day === today ? "para hoje" : "neste dia"}.
                </p>
              </div>
            ) : grouped ? (
              <div className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
                {[...byPro.entries()].map(([id, g]) => {
                  const n = g.items.filter((r) => r.status !== "cancelled").length;
                  // mostra os 2 próximos de cada profissional; o resto abre ao tocar
                  let from = day === today ? g.items.findIndex((r) => r.status !== "cancelled" && r.ends_at > nowIso) : 0;
                  if (from < 0) from = Math.max(0, g.items.length - 2);
                  from = Math.min(from, Math.max(0, g.items.length - 2));
                  const preview = g.items.slice(from, from + 2);
                  const rest = g.items.length - preview.length;
                  return (
                    <div key={id} className="px-4 py-2 sm:px-5">
                      <Link
                        href={href({ ver: id })}
                        className="flex items-center gap-2 pt-1 text-[11px] font-medium uppercase tracking-wider text-stone-500 hover:text-brand-700"
                      >
                        <span className="truncate">{g.name}</span>
                        <span>·</span>
                        <span className="shrink-0">
                          {n} horário{n === 1 ? "" : "s"}
                        </span>
                      </Link>
                      {rest <= 1 ? (
                        <ul className="divide-y divide-stone-100 dark:divide-stone-800">{g.items.map(row)}</ul>
                      ) : (
                        <details className="group">
                          <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                            <ul className="divide-y divide-stone-100 group-open:hidden dark:divide-stone-800">
                              {preview.map(row)}
                            </ul>
                            <p className="py-1.5 text-center text-sm text-brand-700 dark:text-brand-300">
                              <span className="group-open:hidden">
                                + {rest} de {g.name.split(" ")[0]} ▾
                              </span>
                              <span className="hidden group-open:inline">Mostrar menos ▴</span>
                            </p>
                          </summary>
                          <ul className="divide-y divide-stone-100 dark:divide-stone-800">{g.items.map(row)}</ul>
                        </details>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <ul className="mt-2 divide-y divide-stone-100 px-4 sm:px-5 dark:divide-stone-800">{list.map(row)}</ul>
            )}
            <Link
              href={`/painel/agenda?data=${day}`}
              className="mt-1 block rounded-b-2xl bg-brand-50/70 py-3 text-center text-sm font-semibold text-brand-700 dark:bg-brand-950/40 dark:text-brand-300"
            >
              Abrir o dia completo na agenda ›
            </Link>
          </Card>
        </div>
      )}

      {tab === "desempenho" && (
        <Card className="p-0">
          <div className="border-b border-stone-100 px-4 py-3 dark:border-stone-800">
            <div className="flex items-center justify-between gap-2">
              <h2 className="min-w-0 truncate font-display text-lg font-semibold">
                {isMe ? "Meus números" : proFirst ? `Números de ${proFirst}` : "Números do salão"}
              </h2>
              <Link
                href="/painel/relatorios"
                className="shrink-0 text-sm text-brand-700 dark:text-brand-300"
              >
                Relatórios ›
              </Link>
            </div>
            <p className="text-xs text-stone-500">Atendimentos concluídos de 1º de {monthName} até agora</p>
            {/* o valor em dinheiro ocupa a linha toda para aparecer inteiro (sem "R$ 2.89...") */}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Stat label="No mês" value={String(done.length)} />
              <Stat label="Hoje" value={String(todayDone)} />
              {showMoney && <Stat label="Faturado no mês" value={formatPrice(monthRevenue)} wide />}
            </div>
          </div>
          {grouped && teamList.length > 0 && (
            <ul className="divide-y divide-stone-100 dark:divide-stone-800">
              <li className="flex items-center gap-3 px-4 py-2 text-[11px] font-medium uppercase tracking-wider text-stone-500">
                <span className="flex-1">Por profissional</span>
                <span>Atend.</span>
                {showMoney && <span className="min-w-24 text-right">Faturado</span>}
              </li>
              {teamList.map((t) => (
                <li key={t.id}>
                  <Link
                    href={href({ ver: t.id })}
                    className="flex items-center gap-3 px-4 py-2.5 hover:bg-stone-50 dark:hover:bg-stone-800/50"
                  >
                    <Avatar name={t.name} size={30} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{t.name}</span>
                    <span className="text-sm tabular-nums text-stone-600 dark:text-stone-300">{t.count}</span>
                    {showMoney && (
                      <span className="min-w-24 shrink-0 whitespace-nowrap text-right text-sm font-semibold tabular-nums">
                        {formatPrice(t.cents)}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {topServices.length > 0 ? (
            <div className="border-t border-stone-100 px-4 py-3 dark:border-stone-800">
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-stone-500">
                {isMe ? "Serviços que mais fiz" : "Serviços mais realizados"}
              </p>
              <ul className="flex flex-col gap-1.5">
                {topServices.map(([name, n]) => (
                  <li key={name} className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    <span
                      className="h-1.5 rounded-full bg-brand-300"
                      style={{ width: `${Math.max(8, (n / topServices[0][1]) * 80)}px` }}
                    />
                    <span className="w-8 text-right tabular-nums text-stone-500">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="px-4 py-6 text-center text-sm text-stone-500">Nenhum atendimento ainda este mês.</p>
          )}
        </Card>
      )}

      {tab === "clientes" && (
        <div className="flex min-w-0 flex-col gap-4">
          {owner && (
            <Card className="p-0">
              <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-4 py-3 dark:border-stone-800">
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-semibold">Trazer de volta</h2>
                  <p className="text-xs text-stone-500">Sem horário marcado e já no tempo de voltar</p>
                </div>
                <Link href="/painel/clientes" className="shrink-0 text-sm text-brand-700 dark:text-brand-300">
                  Ver {comeBack.length} ›
                </Link>
              </div>
              {comeBack.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-stone-500">Todos os clientes estão em dia. Ótimo!</p>
              ) : (
                <ul className="divide-y divide-stone-100 dark:divide-stone-800">
                  {comeBack.slice(0, 5).map((c) => (
                    <li key={c.client_id} className="flex items-center gap-3 px-4 py-2.5">
                      <Avatar name={c.name} src={c.avatar_url} size={34} />
                      <Link href={`/painel/clientes/${c.client_id}`} className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{c.name ?? c.phone}</p>
                        <p className="text-xs text-stone-500">última visita há {daysSince(c.last_visit_at)} dias</p>
                      </Link>
                      <a
                        href={whatsappLink(c.phone, comeBackMessage(c, salon.name, bookingLink))}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-emerald-600/40 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                      >
                        Chamar
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          <Card className="p-0">
            <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-4 py-3 dark:border-stone-800">
              <h2 className="font-display text-lg font-semibold">Aniversários da semana</h2>
              {birthdays.length > 0 && <span className="text-sm text-stone-500">{birthdays.length}</span>}
            </div>
            {birthdays.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-stone-500">Nenhum aniversário nos próximos 7 dias.</p>
            ) : (
              <BirthdayList
                items={birthdays.map((c) => (
                  <li key={c.client_id} className="flex items-center gap-3 px-4 py-2.5">
                    <Avatar name={c.name} src={c.avatar_url} size={34} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{c.name ?? c.phone}</p>
                      <p className="text-xs text-stone-500">
                        {c.birthday!.slice(8, 10)}/{c.birthday!.slice(5, 7)}
                      </p>
                    </div>
                    <a
                      href={whatsappLink(c.phone, birthdayMessage(c, salon.name, bookingLink))}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg border border-emerald-600/40 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                    >
                      Parabéns
                    </a>
                  </li>
                ))}
              />
            )}
          </Card>
        </div>
      )}

      {/* Divulgação: fica fechada até tocar */}
      <details className="group rounded-2xl border border-stone-200/80 bg-white dark:border-stone-800 dark:bg-stone-900">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block font-semibold">📣 Divulgar o salão</span>
            <span className="block text-xs text-stone-500 group-open:hidden">
              Link de agendamento, atendimento guiado e horários livres
            </span>
          </span>
          <span aria-hidden className="text-stone-400 transition group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="flex flex-col gap-3 px-3 pb-3">
          <ShareLink slug={salon.slug} salonName={salon.name} />
          {owner && <AssistantLink slug={salon.slug} salonName={salon.name} ai={assistantAi} />}
          <Link
            href={`/painel/agenda/livres?data=${day}`}
            className="rounded-xl border border-stone-200 px-4 py-3 text-sm font-medium hover:bg-stone-50 dark:border-stone-800 dark:hover:bg-stone-800/50"
          >
            Divulgar horários livres ›
          </Link>
        </div>
      </details>
    </main>
  );
}

/** Mostra os 5 primeiros aniversários e o resto ao tocar. */
function BirthdayList({ items }: { items: React.ReactNode[] }) {
  if (items.length <= 6) return <ul className="divide-y divide-stone-100 dark:divide-stone-800">{items}</ul>;
  return (
    <>
      <ul className="divide-y divide-stone-100 dark:divide-stone-800">{items.slice(0, 5)}</ul>
      <details className="group border-t border-stone-100 dark:border-stone-800">
        <summary className="cursor-pointer list-none py-2.5 text-center text-sm text-brand-700 dark:text-brand-300 [&::-webkit-details-marker]:hidden">
          <span className="group-open:hidden">Ver mais {items.length - 5} ▾</span>
          <span className="hidden group-open:inline">Mostrar menos ▴</span>
        </summary>
        <ul className="divide-y divide-stone-100 border-t border-stone-100 dark:divide-stone-800 dark:border-stone-800">
          {items.slice(5)}
        </ul>
      </details>
    </>
  );
}

function WhoChip({
  href,
  on,
  label,
  name,
  src,
  star,
}: {
  href: string;
  on: boolean;
  label: string;
  name?: string;
  src?: string | null;
  star?: boolean;
}) {
  return (
    <Link
      href={href}
      replace
      scroll={false}
      aria-current={on ? "true" : undefined}
      className={`flex shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-3.5 text-sm transition ${
        on
          ? "border-stone-900 bg-stone-900 text-white dark:border-brand-300 dark:bg-brand-300 dark:text-stone-950"
          : "border-stone-200 bg-white hover:border-stone-400 dark:border-stone-800 dark:bg-stone-900"
      }`}
    >
      {star ? (
        <span
          className={`flex h-[26px] w-[26px] items-center justify-center rounded-full text-xs ${on ? "bg-fuchsia-600 text-white" : "bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-200"}`}
        >
          ★
        </span>
      ) : (
        <Avatar name={name ?? label} src={src} size={26} />
      )}
      {label}
    </Link>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/20 bg-white/10 px-2.5 py-2 backdrop-blur">
      <p className="truncate text-[10px] text-white/75">{label}</p>
      <p className="whitespace-nowrap font-display text-lg font-semibold tabular-nums leading-tight">{value}</p>
    </div>
  );
}

/** Aviso curto, em etiqueta, que leva para onde resolver. */
function Notify({ href, n, children }: { href: string; n?: number; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-brand-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-brand-50 dark:border-brand-800 dark:bg-stone-900 dark:text-stone-200"
    >
      {n !== undefined && <b className="text-brand-700 dark:text-brand-300">{n}</b>}
      <span className="truncate">{children}</span>
      <span aria-hidden className="text-stone-400">
        ›
      </span>
    </Link>
  );
}

function Stat({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={`min-w-0 rounded-xl bg-stone-50 px-2.5 py-2 dark:bg-stone-800/60 ${wide ? "col-span-2" : ""}`}>
      <p className="text-[11px] text-stone-500">{label}</p>
      <p className={`whitespace-nowrap font-display font-semibold tabular-nums ${wide ? "text-2xl" : "text-lg"}`}>
        {value}
      </p>
    </div>
  );
}
