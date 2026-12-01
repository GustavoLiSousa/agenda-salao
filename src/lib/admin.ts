/** Linhas que as consultas do administrador devolvem. */

export type AdminSalon = {
  id: string;
  name: string;
  slug: string;
  whatsapp: string | null;
  created_at: string;
  owners: { name: string; email: string }[];
  team: { name: string; active: boolean; email: string | null; permissions: string[] | null }[];
  clients_count: number;
  appts_30d: number;
  last_appt: string | null;
  price_cents: number | null;
  cycle: string | null;
  next_due: string | null;
  status: string | null;
  notes: string | null;
  last_payment: string | null;
  plan_key?: string | null;
  extra_features?: string[];
  setup_fee_cents?: number | null;
  setup_waived?: boolean;
  setup_paid_on?: string | null;
  custom_domain?: string | null;
  custom_domain_status?: string | null;
};

export type AppError = {
  id: number;
  source: "servidor" | "navegador";
  message: string;
  path: string | null;
  digest: string | null;
  details: Record<string, unknown>;
  user_id: string | null;
  occurrences: number;
  first_seen: string;
  last_seen: string;
  resolved_at: string | null;
};

/** Valor da licença convertido para o mês (para somar o que entra por mês). */
export function monthlyCents(price: number | null, cycle: string | null) {
  if (!price) return 0;
  const months = cycle === "anual" ? 12 : cycle === "semestral" ? 6 : cycle === "trimestral" ? 3 : 1;
  return Math.round(price / months);
}

export const fmtDate = (d: string | null) =>
  d
    ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(
        new Date(d.length === 10 ? `${d}T12:00:00Z` : d),
      )
    : "—";

export const fmtDateTime = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Sao_Paulo",
      }).format(new Date(iso))
    : "—";

export const TONE = {
  red: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  green: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  stone: "bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
} as const;

/** Chama uma consulta do administrador que devolve uma lista. */
export async function listRpc<T>(
  supabase: { rpc: (fn: string) => PromiseLike<{ data: unknown; error: { message: string } | null }> },
  fn: "admin_salons" | "admin_users",
) {
  const { data, error } = await supabase.rpc(fn);
  return { data: (data ?? null) as T[] | null, error };
}
