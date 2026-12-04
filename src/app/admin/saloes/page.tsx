import Link from "next/link";
import { Badge, Card, Notice, PageHeader } from "@/components/ui";
import { TONE, fmtDate, type AdminSalon, listRpc } from "@/lib/admin";
import { formatPrice } from "@/lib/format";
import { CYCLES, paymentSituation } from "@/lib/license";
import { requireAdmin } from "@/lib/session";

export const metadata = { title: "Salões e licenças | Agenda Inteligente" };

const FILTERS = [
  { key: "", label: "Todos" },
  { key: "atencao", label: "Atrasados e vencendo" },
  { key: "teste", label: "Em teste" },
  { key: "ativa", label: "Ativos" },
];

export default async function AdminSaloes({ searchParams }: { searchParams: Promise<{ f?: string; q?: string }> }) {
  const { f = "", q = "" } = await searchParams;
  const { supabase } = await requireAdmin();
  const { data, error } = await listRpc<AdminSalon>(supabase, "admin_salons");
  const term = q.trim().toLowerCase();
  const rows = (data ?? [])
    .map((s) => ({ s, sit: paymentSituation(s) }))
    .filter(({ s, sit }) =>
      f === "atencao"
        ? ["atrasado", "suspensa", "vence-hoje", "vence-logo"].includes(sit.key)
        : f
          ? s.status === f
          : true,
    )
    .filter(({ s }) => !term || `${s.name} ${s.slug} ${s.owners.map((o) => `${o.name} ${o.email}`).join(" ")}`.toLowerCase().includes(term))
    .sort((a, b) => (a.s.next_due ?? "9999").localeCompare(b.s.next_due ?? "9999"));

  return (
    <main className="flex flex-col gap-4">
      <PageHeader title="Salões e licenças" subtitle="Quanto cada salão paga, quando vence e se está em dia." />
      {error && <Notice kind="error">Não consegui carregar: {error.message}</Notice>}
      <form className="flex flex-wrap gap-2">
        <input type="hidden" name="f" value={f} />
        <input
          name="q"
          defaultValue={q}
          placeholder="Buscar salão ou dono"
          className="min-w-0 flex-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
        />
        <button className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-medium text-white dark:bg-stone-100 dark:text-stone-900">
          Buscar
        </button>
      </form>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((x) => (
          <Link
            key={x.key}
            href={`/admin/saloes?f=${x.key}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
            className={`rounded-full px-3 py-1 text-sm ${
              f === x.key ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-200"
            }`}
          >
            {x.label}
          </Link>
        ))}
      </div>
      <Card className="p-0">
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-sm text-stone-500">Nenhum salão encontrado.</p>
        ) : (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {rows.map(({ s, sit }) => (
              <li key={s.id}>
                <Link href={`/admin/saloes/${s.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-stone-50 dark:hover:bg-stone-800/50">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{s.name}</p>
                    <p className="truncate text-xs text-stone-500">
                      {s.owners.length ? s.owners.map((o) => o.name).join(", ") : "Sem dono cadastrado"} · {s.team.length} na equipe ·{" "}
                      {s.appts_30d} agendamentos em 30 dias
                    </p>
                  </div>
                  <div className="shrink-0 text-right text-xs text-stone-500">
                    <p className="font-medium text-stone-800 dark:text-stone-200">
                      {s.price_cents ? `${formatPrice(s.price_cents)} ${CYCLES[s.cycle as keyof typeof CYCLES]?.toLowerCase() ?? ""}` : "Valor a definir"}
                    </p>
                    <p>vence {fmtDate(s.next_due)}</p>
                  </div>
                  <Badge className={TONE[sit.tone]}>{sit.label}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </main>
  );
}
