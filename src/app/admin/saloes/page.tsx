import Link from "next/link";
import { Badge, Button, Card, Field, Notice, PageHeader } from "@/components/ui";
import { TONE, fmtDate, type AdminSalon, listRpc } from "@/lib/admin";
import { formatPhone, formatPrice } from "@/lib/format";
import { CYCLES, paymentSituation } from "@/lib/license";
import { requireAdmin } from "@/lib/session";
import { savePlatformWhatsapp } from "./actions";

export const metadata = { title: "Salões e licenças | Agenda Inteligente" };

const FILTERS = [
  { key: "", label: "Todos" },
  { key: "atencao", label: "Atrasados e vencendo" },
  { key: "teste", label: "Em teste" },
  { key: "ativa", label: "Ativos" },
];

export default async function AdminSaloes({ searchParams }: { searchParams: Promise<{ f?: string; q?: string; ok?: string; erro?: string }> }) {
  const { f = "", q = "", ok, erro } = await searchParams;
  const { supabase } = await requireAdmin();
  const [{ data, error }, { data: contact }, { data: limited }] = await Promise.all([
    listRpc<AdminSalon>(supabase, "admin_salons"),
    supabase.from("platform_settings").select("whatsapp").maybeSingle<{ whatsapp: string | null }>(),
    supabase
      .from("salon_licenses")
      .select("salon_id, access_level")
      .neq("access_level", "liberado")
      .returns<{ salon_id: string; access_level: string }[]>(),
  ]);
  const accessOf = new Map((limited ?? []).map((l) => [l.salon_id, l.access_level]));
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
      {ok === "whatsapp" && <Notice kind="success">WhatsApp salvo.</Notice>}
      {erro && <Notice kind="error">{erro}</Notice>}
      <Card>
        <form action={savePlatformWhatsapp} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field
              label="Seu WhatsApp no aviso de licença"
              name="whatsapp"
              type="tel"
              inputMode="tel"
              defaultValue={formatPhone(contact?.whatsapp)}
              placeholder="(11) 98888-7777"
            />
          </div>
          <Button>Salvar número</Button>
        </form>
        <p className="mt-2 text-xs text-stone-500">
          Quando a licença está vencendo, vencida ou suspensa, o proprietário vê o botão &quot;Falar no WhatsApp&quot;, que abre a
          conversa com este número. Vazio = sem botão.
        </p>
      </Card>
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
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <Badge className={TONE[sit.tone]}>{sit.label}</Badge>
                    {accessOf.has(s.id) && (
                      <Badge className={TONE.red}>{accessOf.get(s.id) === "bloqueado" ? "Bloqueado" : "Restrito"}</Badge>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </main>
  );
}
