import { lockedFeature } from "@/components/plan-lock";
import Link from "next/link";
import { Badge, Card, PageHeader } from "@/components/ui";
import { requireOwner } from "@/lib/session";
import { describe, type AuditLog, type NameMaps } from "@/lib/audit-text";

export const metadata = { title: "Auditoria | Agenda Inteligente" };

type Log = AuditLog;

const ENTITY: Record<string, string> = {
  appointments: "Agendamento",
  clients: "Cliente",
  services: "Serviço",
  professionals: "Profissional",
  professional_services: "Serviço do profissional",
  working_hours: "Horário de trabalho",
  working_day_overrides: "Expediente do dia",
  time_blocks: "Folga / bloqueio",
  packages: "Pacote",
  package_items: "Item do pacote",
  client_packages: "Pacote vendido",
  client_package_items: "Saldo de pacote",
  package_uses: "Uso de pacote",
  package_requests: "Pedido de pacote",
  reviews: "Avaliação",
  salon_members: "Acesso da equipe",
  salon_join_requests: "Pedido para entrar na equipe",
  salons: "Dados do salão",
  deposit_rules: "Regra de sinal",
  payments: "Pagamento",
  professional_commissions: "Comissão",
  service_commissions: "Comissão por serviço",
  commission_payouts: "Pagamento de comissão",
  appointment_payments: "Baixa de pagamento",
  payment_skips: "Baixa pulada",
  commission_adjustments: "Vale / bônus",
  salon_commission_settings: "Regra da casa",
  house_service_commissions: "Regra da casa por serviço",
  products: "Produto",
  stock_movements: "Movimentação de estoque",
};

const KIND: Record<Log["actor_kind"], { label: string; cls: string }> = {
  dono: { label: "Dono", cls: "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-950 dark:text-fuchsia-200" },
  equipe: { label: "Equipe", cls: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200" },
  cliente: { label: "Cliente", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  sistema: { label: "Link / sistema", cls: "bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300" },
};

const DOT: Record<Log["action"], string> = {
  criou: "bg-emerald-500",
  alterou: "bg-amber-500",
  apagou: "bg-red-500",
};

const PERIODS = { "1": "Hoje", "7": "7 dias", "30": "30 dias", "90": "90 dias" } as const;

export default async function AuditoriaPage({
  searchParams,
}: {
  searchParams: Promise<{ quem?: string; o_que?: string; periodo?: string; pagina?: string }>;
}) {
  const q = await searchParams;
  const { supabase, membership } = await requireOwner();
  const locked = await lockedFeature(membership.salon.id, "auditoria", "Auditoria");
  if (locked) return locked;
  const tz = membership.salon.timezone;
  const period = q.periodo && q.periodo in PERIODS ? q.periodo : "7";
  const page = Math.max(0, Number(q.pagina ?? 0) || 0);
  const size = 50;
  const since = new Date(Date.now() - Number(period) * 86_400_000).toISOString();

  let query = supabase
    .from("audit_logs")
    .select("id, actor_label, actor_kind, action, entity, entity_id, details, created_at", { count: "exact" })
    .eq("salon_id", membership.salon.id)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .range(page * size, page * size + size - 1);
  if (q.quem && q.quem in KIND) query = query.eq("actor_kind", q.quem);
  if (q.o_que && q.o_que in ENTITY) query = query.eq("entity", q.o_que);
  const { data, count } = await query.returns<Log[]>();

  // registros antigos não guardaram os nomes: busca agora pelo id
  const ids = (k: string) => [
    ...new Set(
      (data ?? [])
        .map((l) => (l.details.depois ?? l.details.antes ?? {})[k])
        .filter((v): v is string => typeof v === "string"),
    ),
  ];
  const own = (entity: string) => [
    ...new Set((data ?? []).filter((l) => l.entity === entity && l.entity_id).map((l) => l.entity_id as string)),
  ];
  const pick = async <T,>(table: string, cols: string, list: string[]) =>
    list.length ? ((await supabase.from(table).select(cols).in("id", list.slice(0, 200))).data ?? []) as T[] : [];
  const [cl, sv, pr, pk, cp, pd, ap] = await Promise.all([
    pick<{ id: string; name: string | null; phone: string }>("clients", "id, name, phone", [
      ...ids("client_id"),
      ...own("clients"),
    ]),
    pick<{ id: string; name: string }>("services", "id, name", ids("service_id")),
    pick<{ id: string; name: string }>("professionals", "id, name", ids("professional_id")),
    pick<{ id: string; name: string }>("packages", "id, name", ids("package_id")),
    pick<{ id: string; name: string; client: { name: string | null } | null }>(
      "client_packages",
      "id, name, client:clients(name)",
      [...ids("client_package_id"), ...own("client_packages")],
    ),
    pick<{ id: string; name: string }>("products", "id, name", ids("product_id")),
    pick<{
      id: string;
      starts_at: string;
      client: { name: string | null } | null;
      service: { name: string } | null;
      professional: { name: string } | null;
    }>("appointments", "id, starts_at, client:clients(name), service:services(name), professional:professionals(name)", own("appointments")),
  ]);
  const maps: NameMaps = {
    clients: new Map(cl.map((c) => [c.id, c.name || c.phone])),
    services: new Map(sv.map((x) => [x.id, x.name])),
    pros: new Map(pr.map((x) => [x.id, x.name])),
    packages: new Map(pk.map((x) => [x.id, x.name])),
    clientPackages: new Map(cp.map((x) => [x.id, { name: x.name, client: x.client?.name ?? null }])),
    products: new Map(pd.map((x) => [x.id, x.name])),
    appts: new Map(
      ap.map((x) => [
        x.id,
        { client: x.client?.name ?? null, service: x.service?.name ?? null, pro: x.professional?.name ?? null, starts_at: x.starts_at },
      ]),
    ),
  };

  const href = (p: Record<string, string | undefined>) => {
    const s = new URLSearchParams();
    const all = { quem: q.quem, o_que: q.o_que, periodo: period, ...p };
    for (const [k, v] of Object.entries(all)) if (v) s.set(k, v);
    return `/painel/auditoria?${s}`;
  };
  const chip = (on: boolean) =>
    `shrink-0 rounded-full border px-3 py-1.5 text-sm transition ${
      on
        ? "border-transparent bg-[linear-gradient(110deg,#c026d3,#f43f5e)] text-white"
        : "border-stone-300 bg-white text-stone-700 hover:border-stone-400 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300"
    }`;
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: tz,
    }).format(new Date(iso));

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <PageHeader
        title="Auditoria"
        subtitle="Tudo o que foi criado, alterado ou apagado no salão, por quem e quando."
      />

      <div className="flex flex-col gap-2">
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4">
          {Object.entries(PERIODS).map(([k, v]) => (
            <Link key={k} href={href({ periodo: k, pagina: undefined })} className={chip(period === k)}>
              {v}
            </Link>
          ))}
        </div>
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4">
          <Link href={href({ quem: undefined, pagina: undefined })} className={chip(!q.quem)}>
            Todos
          </Link>
          {Object.entries(KIND).map(([k, v]) => (
            <Link key={k} href={href({ quem: k, pagina: undefined })} className={chip(q.quem === k)}>
              {v.label}
            </Link>
          ))}
        </div>
        <form className="flex gap-2">
          {q.quem && <input type="hidden" name="quem" value={q.quem} />}
          <input type="hidden" name="periodo" value={period} />
          <select
            name="o_que"
            defaultValue={q.o_que ?? ""}
            className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
          >
            <option value="">Tudo</option>
            {Object.entries(ENTITY).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button className="rounded-xl border border-stone-300 px-4 text-sm font-medium dark:border-stone-700">
            Filtrar
          </button>
        </form>
        <p className="text-xs text-stone-500">{count ?? 0} registro(s)</p>
      </div>

      <Card className="p-0">
        {(data ?? []).length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-stone-500">Nenhum registro neste filtro.</p>
        ) : (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {(data ?? []).map((l) => {
              const d = describe(l, tz, maps);
              if (!d) return null;
              const { text, extra } = d;
              return (
                <li key={l.id} className="flex gap-3 px-4 py-3">
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[l.action]}`} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{text}</p>
                    {extra.length > 0 && (
                      <ul className="mt-0.5 text-xs text-stone-600 dark:text-stone-400">
                        {extra.slice(0, 6).map((t) => (
                          <li key={t} className="break-words">
                            • {t}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-stone-500">
                      <span className="tabular-nums">{fmt(l.created_at)}</span>
                      <Badge className={KIND[l.actor_kind].cls}>{KIND[l.actor_kind].label}</Badge>
                      <span>{ENTITY[l.entity] ?? l.entity}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div className="flex justify-between text-sm">
        {page > 0 ? (
          <Link href={href({ pagina: String(page - 1) })} className="text-brand-700 dark:text-brand-300">
            ‹ Mais recentes
          </Link>
        ) : (
          <span />
        )}
        {(count ?? 0) > (page + 1) * size && (
          <Link href={href({ pagina: String(page + 1) })} className="text-brand-700 dark:text-brand-300">
            Mais antigos ›
          </Link>
        )}
      </div>
    </main>
  );
}
