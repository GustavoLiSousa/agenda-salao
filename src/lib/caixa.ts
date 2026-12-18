import type { createClient } from "@/lib/supabase/server";
import { formatPrice } from "@/lib/format";

type Supa = Awaited<ReturnType<typeof createClient>>;

/** Formas de pagamento da baixa (na ordem em que aparecem). */
export const PAY_METHODS = [
  { key: "dinheiro", label: "Dinheiro", icon: "💵" },
  { key: "pix", label: "Pix", icon: "⚡" },
  { key: "debito", label: "Débito", icon: "💳" },
  { key: "credito", label: "Crédito", icon: "💳" },
] as const;
export type PayMethod = (typeof PAY_METHODS)[number]["key"];
export const methodLabel = (m: string | null | undefined) => PAY_METHODS.find((x) => x.key === m)?.label ?? "—";
export const isPayMethod = (m: unknown): m is PayMethod => PAY_METHODS.some((x) => x.key === m);

export const FREE_REASONS = [
  { key: "pacote", label: "Sessão de pacote (já pago)" },
  { key: "cortesia", label: "Cortesia" },
  { key: "outro", label: "Outro motivo" },
] as const;
export const freeLabel = (r: string | null | undefined) => FREE_REASONS.find((x) => x.key === r)?.label ?? "Não cobrado";

/** Baixa de um atendimento (tabela appointment_payments). */
export type Payment = {
  id: string;
  appointment_id: string;
  professional_id: string | null;
  day: string;
  services_cents: number;
  discount_cents: number;
  discount_pct: number | null;
  discount_reason: string | null;
  total_cents: number;
  method1: PayMethod | null;
  amount1_cents: number;
  method2: PayMethod | null;
  amount2_cents: number;
  tip_cents: number;
  tip_method: PayMethod | null;
  free_reason: "pacote" | "cortesia" | "outro" | null;
  note: string | null;
  created_at: string;
};

export const PAYMENT_COLUMNS =
  "id, appointment_id, professional_id, day, services_cents, discount_cents, discount_pct, discount_reason, total_cents, method1, amount1_cents, method2, amount2_cents, tip_cents, tip_method, free_reason, note, created_at";

/** Texto curto da baixa para o card da Agenda: "Pago · Pix R$ 50,00". */
export function paidLabel(p: Payment) {
  if (p.free_reason) return `Baixa · ${freeLabel(p.free_reason).replace(" (já pago)", "")}`;
  if (!p.total_cents) return "Baixa · R$ 0,00";
  const parts = [`${methodLabel(p.method1)} ${formatPrice(p.amount1_cents)}`];
  if (p.method2 && p.amount2_cents) parts.push(`${methodLabel(p.method2)} ${formatPrice(p.amount2_cents)}`);
  return `Pago · ${parts.join(" + ")}`;
}

/**
 * Baixas de vários atendimentos (pelo id). Se o SQL da baixa ainda não rodou,
 * devolve `null` (a Agenda continua como antes).
 */
export async function loadPayments(supabase: Supa, ids: string[]) {
  const out = new Map<string, Payment>();
  if (!ids.length) return out;
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await supabase
      .from("appointment_payments")
      .select(PAYMENT_COLUMNS)
      .in("appointment_id", ids.slice(i, i + 300))
      .returns<Payment[]>();
    if (error) return null;
    for (const p of data ?? []) out.set(p.appointment_id, p);
  }
  return out;
}

/** Atendimento que já terminou e ninguém deu baixa (função sem_baixa do banco). */
export type Pending = {
  id: string;
  professional_id: string;
  professional_name: string | null;
  starts_at: string;
  ends_at: string;
  status: "confirmed" | "completed";
  client_name: string;
  for_name: string | null;
  service_name: string;
  price_cents: number;
  walk_in: boolean;
};

/** Pendentes de baixa. `onlyMine` = só os do próprio profissional. Sem o SQL, devolve vazio. */
export async function loadPending(supabase: Supa, salonId: string, onlyMine: boolean): Promise<Pending[]> {
  const { data, error } = await supabase.rpc("sem_baixa", { p_salon: salonId, p_only_mine: onlyMine });
  return error ? [] : ((data ?? []) as Pending[]);
}

export type MethodTotals = Record<PayMethod, number>;
const zero = (): MethodTotals => ({ dinheiro: 0, pix: 0, debito: 0, credito: 0 });

export type CaixaSummary = {
  /** quantas baixas no período */
  count: number;
  /** serviços recebidos, por forma (sem caixinha) */
  services: MethodTotals;
  servicesTotal: number;
  /** caixinhas, por forma */
  tips: MethodTotals;
  tipsTotal: number;
  discountsCents: number;
  discountCount: number;
  freeCount: number;
  /** caixinha de cada profissional */
  tipsByPro: { id: string; name: string; count: number; cents: number; cashCents: number }[];
};

/**
 * Caixa do período (datas inclusivas): o que entrou por forma de pagamento,
 * descontos e caixinhas por profissional. `null` = o SQL da baixa não rodou.
 */
export async function loadCaixa(
  supabase: Supa,
  salonId: string,
  from: string,
  to: string,
  professionalId?: string,
): Promise<CaixaSummary | null> {
  let q = supabase
    .from("appointment_payments")
    .select(
      "professional_id, total_cents, discount_cents, method1, amount1_cents, method2, amount2_cents, tip_cents, tip_method, free_reason, professional:professionals(name)",
    )
    .eq("salon_id", salonId)
    .gte("day", from)
    .lte("day", to)
    .limit(10000);
  if (professionalId) q = q.eq("professional_id", professionalId);
  const { data, error } = await q.returns<
    (Pick<
      Payment,
      | "professional_id"
      | "total_cents"
      | "discount_cents"
      | "method1"
      | "amount1_cents"
      | "method2"
      | "amount2_cents"
      | "tip_cents"
      | "tip_method"
      | "free_reason"
    > & { professional: { name: string } | null })[]
  >();
  if (error) return null;
  const s: CaixaSummary = {
    count: 0,
    services: zero(),
    servicesTotal: 0,
    tips: zero(),
    tipsTotal: 0,
    discountsCents: 0,
    discountCount: 0,
    freeCount: 0,
    tipsByPro: [],
  };
  const pros = new Map<string, CaixaSummary["tipsByPro"][number]>();
  for (const p of data ?? []) {
    s.count += 1;
    if (p.free_reason) s.freeCount += 1;
    if (p.discount_cents) {
      s.discountsCents += p.discount_cents;
      s.discountCount += 1;
    }
    if (p.method1 && isPayMethod(p.method1)) s.services[p.method1] += p.amount1_cents;
    if (p.method2 && isPayMethod(p.method2)) s.services[p.method2] += p.amount2_cents;
    s.servicesTotal += p.total_cents;
    if (p.tip_cents && p.tip_method && isPayMethod(p.tip_method)) {
      s.tips[p.tip_method] += p.tip_cents;
      s.tipsTotal += p.tip_cents;
      const id = p.professional_id ?? "?";
      const row = pros.get(id) ?? { id, name: p.professional?.name ?? "Profissional", count: 0, cents: 0, cashCents: 0 };
      row.count += 1;
      row.cents += p.tip_cents;
      if (p.tip_method === "dinheiro") row.cashCents += p.tip_cents;
      pros.set(id, row);
    }
  }
  s.tipsByPro = [...pros.values()].sort((a, b) => b.cents - a.cents);
  return s;
}

/**
 * Desconto dado na baixa, por atendimento (appointments.discount_cents > 0).
 * Sem o SQL da baixa, devolve vazio.
 */
export async function loadDiscounts(supabase: Supa, ids: string[]) {
  const out = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await supabase
      .from("appointments")
      .select("id, discount_cents")
      .in("id", ids.slice(i, i + 300))
      .gt("discount_cents", 0)
      .returns<{ id: string; discount_cents: number }[]>();
    if (error) break;
    for (const r of data ?? []) out.set(r.id, r.discount_cents);
  }
  return out;
}
