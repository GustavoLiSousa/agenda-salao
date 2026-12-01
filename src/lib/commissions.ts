import type { createClient } from "@/lib/supabase/server";
import { formatPrice } from "@/lib/format";
import { addDays, dayKey, zonedToDate } from "@/lib/time";
import type { AppointmentStatus, Salon } from "@/lib/types";

type Supa = Awaited<ReturnType<typeof createClient>>;

/** Como a comissão é calculada: % do valor do serviço ou valor fixo por atendimento. */
export type Rule = { mode: "pct" | "fixed"; pct: number | null; fixed_cents: number | null };
export type ProRule = Rule & { product_pct: number | null };

export type Rules = {
  byPro: Map<string, ProRule>;
  /** chave `${professional_id}:${service_id}` */
  byService: Map<string, Rule>;
};

const num = (v: unknown) => (v == null ? null : Number(v));

export async function loadRules(supabase: Supa, salonId: string, professionalId?: string): Promise<Rules> {
  let a = supabase
    .from("professional_commissions")
    .select("professional_id, mode, pct, fixed_cents, product_pct")
    .eq("salon_id", salonId);
  let b = supabase
    .from("service_commissions")
    .select("professional_id, service_id, mode, pct, fixed_cents")
    .eq("salon_id", salonId);
  if (professionalId) {
    a = a.eq("professional_id", professionalId);
    b = b.eq("professional_id", professionalId);
  }
  const [{ data: pros }, { data: svcs }] = await Promise.all([
    a.returns<(ProRule & { professional_id: string })[]>(),
    b.returns<(Rule & { professional_id: string; service_id: string })[]>(),
  ]);
  return {
    byPro: new Map(
      (pros ?? []).map((r) => [
        r.professional_id,
        { mode: r.mode ?? "pct", pct: num(r.pct), fixed_cents: num(r.fixed_cents), product_pct: num(r.product_pct) },
      ]),
    ),
    byService: new Map(
      (svcs ?? []).map((r) => [
        `${r.professional_id}:${r.service_id}`,
        { mode: r.mode, pct: num(r.pct), fixed_cents: num(r.fixed_cents) },
      ]),
    ),
  };
}

/** Regra que vale para este profissional neste serviço (a exceção do serviço vence a regra padrão). */
export function ruleFor(rules: Rules, professionalId: string, serviceId: string): Rule | null {
  return rules.byService.get(`${professionalId}:${serviceId}`) ?? rules.byPro.get(professionalId) ?? null;
}

export function applyRule(rule: Rule | null, priceCents: number): number | null {
  if (!rule) return null;
  if (rule.mode === "fixed") return rule.fixed_cents ?? 0;
  return Math.round((priceCents * (rule.pct ?? 0)) / 100);
}

export function ruleLabel(rule: Rule | null | undefined) {
  if (!rule) return "sem comissão definida";
  if (rule.mode === "fixed") return `${formatPrice(rule.fixed_cents ?? 0)} por atendimento`;
  return `${String(rule.pct ?? 0).replace(".", ",")}% do valor`;
}

export function shortRule(rule: Rule | null | undefined) {
  if (!rule) return "—";
  return rule.mode === "fixed" ? `${formatPrice(rule.fixed_cents ?? 0)} fixo` : `${String(rule.pct ?? 0).replace(".", ",")}%`;
}

export const isDone = (r: { status: AppointmentStatus; ends_at: string }, nowIso = new Date().toISOString()) =>
  r.status === "completed" || (r.status === "confirmed" && r.ends_at < nowIso);

type ApptRow = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  price_cents: number;
  professional_id: string;
  service_id: string;
  service: { name: string } | null;
  client: { name: string | null } | null;
};

type SaleRow = {
  id: string;
  created_at: string;
  product_name: string;
  quantity: number;
  unit_price_cents: number | null;
  professional_id: string | null;
};

export type PayoutRow = {
  id: string;
  professional_id: string;
  period_from: string;
  period_to: string;
  amount_cents: number;
  method: string | null;
  note: string | null;
  paid_at: string;
};

export type StatementLine = {
  id: string;
  starts_at: string;
  day: string;
  service: string;
  client: string;
  priceCents: number;
  byPackage: boolean;
  rule: Rule | null;
  commissionCents: number | null;
};

export type ProSummary = {
  id: string;
  name: string;
  photo_url: string | null;
  rule: ProRule | null;
  count: number;
  byPackage: number;
  producedCents: number;
  serviceCommissionCents: number;
  productSalesCents: number;
  productCommissionCents: number;
  earnedCents: number;
  salonCents: number;
  paidCents: number;
  balanceCents: number;
  missingRule: number;
  upcomingCount: number;
  upcomingCommissionCents: number;
  lines: StatementLine[];
  sales: (SaleRow & { totalCents: number; commissionCents: number })[];
  payouts: PayoutRow[];
};

/**
 * Extrato de comissões do período (datas inclusivas, no fuso do salão).
 * Ganho do profissional = comissão dos serviços feitos + % dos produtos que ele vendeu.
 * "Já pago" = pagamentos registrados para um período dentro deste.
 */
export async function loadCommissions(
  supabase: Supa,
  salon: Pick<Salon, "id" | "timezone">,
  from: string,
  to: string,
  professionalId?: string,
): Promise<ProSummary[]> {
  const tz = salon.timezone;
  const iso = (d: string) => zonedToDate(d, "00:00", tz).toISOString();
  const only = professionalId ? { professional_id: professionalId } : {};
  const nowIso = new Date().toISOString();

  let pros = supabase.from("professionals").select("id, name, photo_url, active").eq("salon_id", salon.id);
  if (professionalId) pros = pros.eq("id", professionalId);

  const [rules, { data: proRows }, { data: appts }, { data: sales }, { data: payouts }] = await Promise.all([
    loadRules(supabase, salon.id, professionalId),
    pros.returns<{ id: string; name: string; photo_url: string | null; active: boolean }[]>(),
    supabase
      .from("appointments")
      .select(
        "id, starts_at, ends_at, status, price_cents, professional_id, service_id, service:services(name), client:clients(name)",
      )
      .eq("salon_id", salon.id)
      .match(only)
      .in("status", ["confirmed", "completed"])
      .gte("starts_at", iso(from))
      .lt("starts_at", iso(addDays(to, 1)))
      .order("starts_at")
      .limit(5000)
      .returns<ApptRow[]>(),
    supabase
      .from("stock_movements")
      .select("id, created_at, product_name, quantity, unit_price_cents, professional_id")
      .eq("salon_id", salon.id)
      .eq("kind", "venda")
      .not("professional_id", "is", null)
      .match(only)
      .gte("created_at", iso(from))
      .lt("created_at", iso(addDays(to, 1)))
      .order("created_at")
      .returns<SaleRow[]>(),
    supabase
      .from("commission_payouts")
      .select("id, professional_id, period_from, period_to, amount_cents, method, note, paid_at")
      .eq("salon_id", salon.id)
      .match(only)
      .gte("period_from", from)
      .lte("period_to", to)
      .order("paid_at")
      .returns<PayoutRow[]>(),
  ]);

  // Sessões de pacote: entram na comissão pelo preço do serviço (o cliente já pagou no pacote).
  const doneIds = (appts ?? []).filter((r) => isDone(r, nowIso)).map((r) => r.id);
  const pkg = new Set<string>();
  for (let i = 0; i < doneIds.length; i += 300) {
    const { data } = await supabase
      .from("package_uses")
      .select("appointment_id")
      .in("appointment_id", doneIds.slice(i, i + 300))
      .is("undone_at", null)
      .returns<{ appointment_id: string }[]>();
    for (const r of data ?? []) pkg.add(r.appointment_id);
  }

  const map = new Map<string, ProSummary>();
  const get = (id: string, name = "Profissional", photo: string | null = null) => {
    let p = map.get(id);
    if (!p) {
      p = {
        id,
        name,
        photo_url: photo,
        rule: rules.byPro.get(id) ?? null,
        count: 0,
        byPackage: 0,
        producedCents: 0,
        serviceCommissionCents: 0,
        productSalesCents: 0,
        productCommissionCents: 0,
        earnedCents: 0,
        salonCents: 0,
        paidCents: 0,
        balanceCents: 0,
        missingRule: 0,
        upcomingCount: 0,
        upcomingCommissionCents: 0,
        lines: [],
        sales: [],
        payouts: [],
      };
      map.set(id, p);
    }
    return p;
  };
  for (const r of proRows ?? []) if (r.active || professionalId) get(r.id, r.name, r.photo_url);

  for (const a of appts ?? []) {
    const p = get(a.professional_id);
    const rule = ruleFor(rules, a.professional_id, a.service_id);
    const c = applyRule(rule, a.price_cents);
    if (!isDone(a, nowIso)) {
      p.upcomingCount += 1;
      p.upcomingCommissionCents += c ?? 0;
      continue;
    }
    const byPackage = pkg.has(a.id);
    p.count += 1;
    if (byPackage) p.byPackage += 1;
    p.producedCents += a.price_cents;
    p.serviceCommissionCents += c ?? 0;
    if (c == null) p.missingRule += 1;
    p.lines.push({
      id: a.id,
      starts_at: a.starts_at,
      day: dayKey(a.starts_at, tz),
      service: a.service?.name ?? "Serviço",
      client: a.client?.name ?? "Cliente",
      priceCents: a.price_cents,
      byPackage,
      rule,
      commissionCents: c,
    });
  }

  for (const s of sales ?? []) {
    if (!s.professional_id) continue;
    const p = get(s.professional_id);
    const total = Math.abs(s.quantity) * (s.unit_price_cents ?? 0);
    const c = Math.round((total * (p.rule?.product_pct ?? 0)) / 100);
    p.productSalesCents += total;
    p.productCommissionCents += c;
    p.sales.push({ ...s, totalCents: total, commissionCents: c });
  }

  for (const pay of payouts ?? []) {
    const p = get(pay.professional_id);
    p.paidCents += pay.amount_cents;
    p.payouts.push(pay);
  }

  for (const p of map.values()) {
    p.earnedCents = p.serviceCommissionCents + p.productCommissionCents;
    p.salonCents = p.producedCents - p.serviceCommissionCents;
    p.balanceCents = p.earnedCents - p.paidCents;
  }

  return [...map.values()].sort((a, b) => b.earnedCents - a.earnedCents || b.count - a.count || a.name.localeCompare(b.name));
}

/** Exceções por serviço de um profissional, com o nome do serviço. */
export async function loadExceptions(supabase: Supa, professionalId: string) {
  const { data } = await supabase
    .from("service_commissions")
    .select("mode, pct, fixed_cents, service:services(name)")
    .eq("professional_id", professionalId)
    .returns<(Rule & { service: { name: string } | null })[]>();
  return (data ?? []).map((r) => ({
    service: r.service?.name ?? "Serviço",
    rule: { mode: r.mode, pct: num(r.pct), fixed_cents: num(r.fixed_cents) } as Rule,
  }));
}
