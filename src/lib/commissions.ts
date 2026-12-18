import type { createClient } from "@/lib/supabase/server";
import { formatPrice } from "@/lib/format";
import { loadDiscounts } from "@/lib/caixa";
import { addDays, dayKey, zonedToDate } from "@/lib/time";
import type { AppointmentStatus, Salon } from "@/lib/types";

type Supa = Awaited<ReturnType<typeof createClient>>;

/**
 * Como a comissão é calculada: % do valor, valor fixo por atendimento ou os dois somados (misto).
 * `source` diz de onde veio a regra (para mostrar no extrato).
 */
export type RuleMode = "pct" | "fixed" | "mixed";
export type RuleSource = "pro_service" | "pro" | "house_service" | "house" | "courtesy";
export type Rule = { mode: RuleMode; pct: number | null; fixed_cents: number | null; source?: RuleSource };
/** Regra geral do profissional. `mode` vazio = sem regra própria nos serviços (usa a da casa). */
export type ProRule = { mode: RuleMode | null; pct: number | null; fixed_cents: number | null; product_pct: number | null };
export type HouseSettings = {
  mode: RuleMode | null;
  pct: number | null;
  fixed_cents: number | null;
  product_pct: number | null;
  product_base: "price" | "margin";
  courtesy_cents: number;
};

export type Rules = {
  byPro: Map<string, ProRule>;
  /** chave `${professional_id}:${service_id}` */
  byService: Map<string, Rule>;
  house: HouseSettings | null;
  /** regra da casa por serviço, chave service_id */
  houseByService: Map<string, Rule>;
};

const num = (v: unknown) => (v == null ? null : Number(v));
const toRule = (r: { mode: RuleMode; pct: unknown; fixed_cents: unknown }, source?: RuleSource): Rule => ({
  mode: r.mode,
  pct: num(r.pct),
  fixed_cents: num(r.fixed_cents),
  ...(source ? { source } : {}),
});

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
  const [{ data: pros }, { data: svcs }, { data: house }, { data: houseSvcs }] = await Promise.all([
    a.returns<(ProRule & { professional_id: string })[]>(),
    b.returns<(Rule & { professional_id: string; service_id: string })[]>(),
    supabase
      .from("salon_commission_settings")
      .select("mode, pct, fixed_cents, product_pct, product_base, courtesy_cents")
      .eq("salon_id", salonId)
      .maybeSingle<HouseSettings>(),
    supabase
      .from("house_service_commissions")
      .select("service_id, mode, pct, fixed_cents")
      .eq("salon_id", salonId)
      .returns<(Rule & { service_id: string })[]>(),
  ]);
  return {
    byPro: new Map(
      (pros ?? []).map((r) => [
        r.professional_id,
        { mode: r.mode ?? null, pct: num(r.pct), fixed_cents: num(r.fixed_cents), product_pct: num(r.product_pct) },
      ]),
    ),
    byService: new Map((svcs ?? []).map((r) => [`${r.professional_id}:${r.service_id}`, toRule(r, "pro_service")])),
    house: house
      ? {
          mode: house.mode ?? null,
          pct: num(house.pct),
          fixed_cents: num(house.fixed_cents),
          product_pct: num(house.product_pct),
          product_base: house.product_base === "margin" ? "margin" : "price",
          courtesy_cents: Number(house.courtesy_cents ?? 0),
        }
      : null,
    houseByService: new Map((houseSvcs ?? []).map((r) => [r.service_id, toRule(r, "house_service")])),
  };
}

/** A regra geral do profissional, se ele tiver uma própria para serviços. */
export function proRule(rules: Rules, professionalId: string): Rule | null {
  const r = rules.byPro.get(professionalId);
  return r?.mode ? { mode: r.mode, pct: r.pct, fixed_cents: r.fixed_cents, source: "pro" } : null;
}

/** A regra padrão da casa, se o salão tiver uma. */
export function houseRule(rules: Rules): Rule | null {
  const h = rules.house;
  return h?.mode ? { mode: h.mode, pct: h.pct, fixed_cents: h.fixed_cents, source: "house" } : null;
}

/**
 * Regra que vale para este profissional neste serviço, da mais específica para a mais geral:
 * 1º regra dele para o serviço, 2º regra geral dele, 3º regra da casa para o serviço, 4º padrão da casa.
 * (A mesma ordem do banco, em _commission_rule.)
 */
export function ruleFor(rules: Rules, professionalId: string, serviceId: string): Rule | null {
  return (
    rules.byService.get(`${professionalId}:${serviceId}`) ??
    proRule(rules, professionalId) ??
    rules.houseByService.get(serviceId) ??
    houseRule(rules)
  );
}

/** % de produtos do profissional (a dele, ou a padrão da casa). */
export function productPctFor(rules: Rules, professionalId: string): number | null {
  return rules.byPro.get(professionalId)?.product_pct ?? rules.house?.product_pct ?? null;
}

export function applyRule(rule: Rule | null, priceCents: number): number | null {
  if (!rule) return null;
  const pct = Math.round((priceCents * (rule.pct ?? 0)) / 100);
  if (rule.mode === "fixed") return rule.fixed_cents ?? 0;
  if (rule.mode === "mixed") return (rule.fixed_cents ?? 0) + pct;
  return pct;
}

const pctStr = (n: number | null | undefined) => `${String(n ?? 0).replace(".", ",")}%`;

export function ruleLabel(rule: Rule | null | undefined) {
  if (!rule) return "sem comissão definida";
  if (rule.source === "courtesy") return `cortesia (${formatPrice(rule.fixed_cents ?? 0)})`;
  if (rule.mode === "fixed") return `${formatPrice(rule.fixed_cents ?? 0)} por atendimento`;
  if (rule.mode === "mixed") return `${formatPrice(rule.fixed_cents ?? 0)} + ${pctStr(rule.pct)} do valor`;
  return `${pctStr(rule.pct)} do valor`;
}

export function shortRule(rule: Rule | null | undefined) {
  if (!rule) return "—";
  if (rule.source === "courtesy") return "cortesia";
  if (rule.mode === "fixed") return `${formatPrice(rule.fixed_cents ?? 0)} fixo`;
  if (rule.mode === "mixed") return `${formatPrice(rule.fixed_cents ?? 0)} + ${pctStr(rule.pct)}`;
  return pctStr(rule.pct);
}

export const SOURCE_LABEL: Record<RuleSource, string> = {
  pro_service: "regra dele no serviço",
  pro: "regra dele",
  house_service: "regra da casa no serviço",
  house: "padrão da casa",
  courtesy: "cortesia",
};

/** Comissão de uma venda de produto: % sobre o preço de venda ou sobre o lucro (venda − custo). */
export function productCommission(
  pct: number | null,
  base: "price" | "margin",
  qty: number,
  unitPrice: number,
  unitCost: number,
) {
  if (pct == null) return 0;
  const per = base === "margin" ? Math.max(0, unitPrice - unitCost) : unitPrice;
  return Math.round((Math.abs(qty) * per * pct) / 100);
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
  courtesy: boolean | null;
  commission_cents: number | null;
  commission_rule: Rule | null;
  commission_frozen_at: string | null;
  service: { name: string } | null;
  client: { name: string | null } | null;
};

type SaleRow = {
  id: string;
  created_at: string;
  product_name: string;
  quantity: number;
  unit_price_cents: number | null;
  unit_cost_cents: number | null;
  professional_id: string | null;
  commission_cents: number | null;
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

export type AdjustmentKind = "vale" | "desconto" | "bonus";
export const ADJUSTMENT_LABEL: Record<AdjustmentKind, string> = {
  vale: "Vale / adiantamento",
  desconto: "Desconto / estorno",
  bonus: "Bônus",
};
export type AdjustmentRow = {
  id: string;
  professional_id: string;
  day: string;
  kind: AdjustmentKind;
  amount_cents: number;
  note: string | null;
};

export type StatementLine = {
  id: string;
  starts_at: string;
  day: string;
  service: string;
  client: string;
  priceCents: number;
  /** desconto dado na baixa (a comissão sai sobre priceCents − discountCents) */
  discountCents: number;
  byPackage: boolean;
  courtesy: boolean;
  /** valor gravado quando o atendimento terminou (não muda se a regra mudar) */
  frozen: boolean;
  rule: Rule | null;
  commissionCents: number | null;
};

export type ProSummary = {
  id: string;
  name: string;
  photo_url: string | null;
  rule: ProRule | null;
  /** % de produtos que vale para ele (a dele ou a da casa) */
  productPct: number | null;
  productBase: "price" | "margin";
  count: number;
  byPackage: number;
  courtesyCount: number;
  producedCents: number;
  serviceCommissionCents: number;
  productSalesCents: number;
  productCommissionCents: number;
  earnedCents: number;
  salonCents: number;
  /** vales e descontos (tiram do saldo) */
  deductionsCents: number;
  /** bônus (somam ao saldo) */
  bonusCents: number;
  paidCents: number;
  /** caixinhas do período (100% dele, fora da comissão) */
  tipsCents: number;
  tipsCount: number;
  /** caixinha em dinheiro: já ficou com ele na hora */
  tipsCashCents: number;
  /** caixinha no Pix/cartão: entrou no caixa do salão e soma no saldo a repassar */
  tipsToPassCents: number;
  balanceCents: number;
  missingRule: number;
  upcomingCount: number;
  upcomingCommissionCents: number;
  lines: StatementLine[];
  sales: (SaleRow & { totalCents: number; commissionCents: number })[];
  adjustments: AdjustmentRow[];
  payouts: PayoutRow[];
};

/**
 * Grava a comissão dos atendimentos que já terminaram (e das vendas) com a regra de agora.
 * Depois disso o valor não muda mais, mesmo que a regra mude.
 */
export async function freezeCommissions(supabase: Supa, salonId: string) {
  const { error } = await supabase.rpc("freeze_commissions", { p_salon: salonId });
  if (error) console.error("freeze_commissions", error.message);
}

/**
 * Extrato de comissões do período (datas inclusivas, no fuso do salão).
 * Ganho do profissional = comissão dos serviços feitos + % dos produtos que ele vendeu.
 * Saldo = ganho + caixinhas que entraram no caixa (Pix/cartão) + bônus − vales/descontos − pagamentos
 * registrados para um período dentro deste. Caixinha em dinheiro já ficou com ele na hora.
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

  await freezeCommissions(supabase, salon.id);

  let pros = supabase.from("professionals").select("id, name, photo_url, active").eq("salon_id", salon.id);
  if (professionalId) pros = pros.eq("id", professionalId);

  const [rules, { data: proRows }, { data: appts }, { data: sales }, { data: payouts }, { data: adjustments }] =
    await Promise.all([
      loadRules(supabase, salon.id, professionalId),
      pros.returns<{ id: string; name: string; photo_url: string | null; active: boolean }[]>(),
      supabase
        .from("appointments")
        .select(
          "id, starts_at, ends_at, status, price_cents, professional_id, service_id, courtesy, commission_cents, commission_rule, commission_frozen_at, service:services(name), client:clients(name)",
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
        .select("id, created_at, product_name, quantity, unit_price_cents, unit_cost_cents, professional_id, commission_cents")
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
      supabase
        .from("commission_adjustments")
        .select("id, professional_id, day, kind, amount_cents, note")
        .eq("salon_id", salon.id)
        .match(only)
        .gte("day", from)
        .lte("day", to)
        .order("day")
        .returns<AdjustmentRow[]>(),
    ]);

  // Desconto dado na baixa do pagamento (coluna nova: sem o SQL da baixa, fica zero)
  const discountById = await loadDiscounts(supabase, (appts ?? []).map((r) => r.id));
  // Caixinhas do período (tabela nova: sem o SQL da baixa, fica vazio)
  let tipsQ = supabase
    .from("appointment_payments")
    .select("professional_id, tip_cents, tip_method")
    .eq("salon_id", salon.id)
    .gt("tip_cents", 0)
    .gte("day", from)
    .lte("day", to);
  if (professionalId) tipsQ = tipsQ.eq("professional_id", professionalId);
  const { data: tips } = await tipsQ.returns<{ professional_id: string | null; tip_cents: number; tip_method: string | null }[]>();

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

  const courtesyRule = (): Rule => ({
    mode: "fixed",
    pct: null,
    fixed_cents: rules.house?.courtesy_cents ?? 0,
    source: "courtesy",
  });
  const productBase = rules.house?.product_base ?? "price";

  const map = new Map<string, ProSummary>();
  const get = (id: string, name = "Profissional", photo: string | null = null) => {
    let p = map.get(id);
    if (!p) {
      p = {
        id,
        name,
        photo_url: photo,
        rule: rules.byPro.get(id) ?? null,
        productPct: productPctFor(rules, id),
        productBase,
        count: 0,
        byPackage: 0,
        courtesyCount: 0,
        producedCents: 0,
        serviceCommissionCents: 0,
        productSalesCents: 0,
        productCommissionCents: 0,
        earnedCents: 0,
        salonCents: 0,
        deductionsCents: 0,
        bonusCents: 0,
        paidCents: 0,
        tipsCents: 0,
        tipsCount: 0,
        tipsCashCents: 0,
        tipsToPassCents: 0,
        balanceCents: 0,
        missingRule: 0,
        upcomingCount: 0,
        upcomingCommissionCents: 0,
        lines: [],
        sales: [],
        adjustments: [],
        payouts: [],
      };
      map.set(id, p);
    }
    return p;
  };
  for (const r of proRows ?? []) if (r.active || professionalId) get(r.id, r.name, r.photo_url);

  for (const a of appts ?? []) {
    const p = get(a.professional_id);
    const courtesy = !!a.courtesy;
    const frozen = a.commission_frozen_at != null && a.commission_cents != null;
    const rule = frozen
      ? a.commission_rule
        ? toRule(a.commission_rule, a.commission_rule.source)
        : null
      : courtesy
        ? courtesyRule()
        : ruleFor(rules, a.professional_id, a.service_id);
    const discount = Math.min(a.price_cents, discountById.get(a.id) ?? 0);
    const net = a.price_cents - discount;
    const c = frozen ? a.commission_cents : applyRule(rule, net);
    if (!isDone(a, nowIso)) {
      p.upcomingCount += 1;
      p.upcomingCommissionCents += c ?? 0;
      continue;
    }
    const byPackage = pkg.has(a.id);
    p.count += 1;
    if (byPackage) p.byPackage += 1;
    if (courtesy) p.courtesyCount += 1;
    else p.producedCents += net;
    p.serviceCommissionCents += c ?? 0;
    if (c == null) p.missingRule += 1;
    p.lines.push({
      id: a.id,
      starts_at: a.starts_at,
      day: dayKey(a.starts_at, tz),
      service: a.service?.name ?? "Serviço",
      client: a.client?.name ?? "Cliente",
      priceCents: a.price_cents,
      discountCents: discount,
      byPackage,
      courtesy,
      frozen,
      rule,
      commissionCents: c,
    });
  }

  for (const s of sales ?? []) {
    if (!s.professional_id) continue;
    const p = get(s.professional_id);
    const total = Math.abs(s.quantity) * (s.unit_price_cents ?? 0);
    const c =
      s.commission_cents ??
      productCommission(p.productPct, productBase, s.quantity, s.unit_price_cents ?? 0, s.unit_cost_cents ?? 0);
    p.productSalesCents += total;
    p.productCommissionCents += c;
    p.sales.push({ ...s, totalCents: total, commissionCents: c });
  }

  for (const adj of adjustments ?? []) {
    const p = get(adj.professional_id);
    if (adj.kind === "bonus") p.bonusCents += adj.amount_cents;
    else p.deductionsCents += adj.amount_cents;
    p.adjustments.push(adj);
  }

  for (const t of tips ?? []) {
    if (!t.professional_id) continue;
    const p = get(t.professional_id);
    p.tipsCents += t.tip_cents;
    p.tipsCount += 1;
    if (t.tip_method === "dinheiro") p.tipsCashCents += t.tip_cents;
    else p.tipsToPassCents += t.tip_cents;
  }

  for (const pay of payouts ?? []) {
    const p = get(pay.professional_id);
    p.paidCents += pay.amount_cents;
    p.payouts.push(pay);
  }

  for (const p of map.values()) {
    p.earnedCents = p.serviceCommissionCents + p.productCommissionCents;
    p.salonCents = p.producedCents - p.serviceCommissionCents;
    p.balanceCents = p.earnedCents + p.tipsToPassCents + p.bonusCents - p.deductionsCents - p.paidCents;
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
    rule: toRule(r),
  }));
}
