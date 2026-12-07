import Link from "next/link";
import { Card, Notice, PageHeader, Stat } from "@/components/ui";
import { fmtDate, monthlyCents, type AdminSalon, listRpc } from "@/lib/admin";
import { formatPrice } from "@/lib/format";
import { requireAdmin } from "@/lib/session";

export const metadata = { title: "Relatório | Administração" };

type Insights = {
  salons_by_month: { month: string; salons: number; users: number; appts: number }[];
  by_plan: { plan: string; n: number }[];
  by_status: Record<string, number>;
  top_salons: { name: string; slug: string; appts: number; revenue: number; clients: number }[];
  quiet_salons: { id: string; name: string; slug: string; last: string | null }[];
  adoption: { salons: number; whatsapp: number; agent: number; own_domain: number; reminders: number; return: number; with_logo: number };
  people: { users: number; active_30d: number; new_30d: number; with_push: number; clients: number; clients_with_account: number };
  appts: { last_30d: number; cancelled_30d: number; no_show_30d: number; online_30d: number; created_30d: number };
  reviews: { count_30d: number; avg_30d: number | null };
};

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const MONTH = (m: string) =>
  new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${m}-15T12:00:00Z`)).replace(".", "");
const STATUS: Record<string, string> = { teste: "Em teste", ativa: "Ativa", suspensa: "Suspensa", cancelada: "Cancelada" };

/** Números gerais da plataforma e ideias do que fazer com eles. */
export default async function AdminRelatorio() {
  const { supabase } = await requireAdmin();
  const [{ data, error }, salons] = await Promise.all([
    supabase.rpc("admin_insights").returns<Insights>(),
    listRpc<AdminSalon>(supabase, "admin_salons"),
  ]);
  const i = data as Insights | null;
  if (!i) {
    return (
      <main className="flex flex-col gap-4">
        <PageHeader title="Relatório" subtitle="Como estão os salões e os usuários da plataforma." />
        <Notice kind="error">
          {error && /admin_insights|schema cache|does not exist/i.test(error.message)
            ? "Rode o arquivo fase9_adm_usuarios_e_relatorio.sql no Supabase para liberar o relatório."
            : `Não consegui carregar: ${error?.message ?? "sem dados"}`}
        </Notice>
      </main>
    );
  }
  const mrr = (salons.data ?? []).filter((s) => s.status === "ativa").reduce((t, s) => t + monthlyCents(s.price_cents, s.cycle), 0);
  const a = i.adoption;
  const total = a.salons || 0;
  const maxBar = Math.max(1, ...i.salons_by_month.map((m) => m.appts));
  const trial = i.by_status.teste ?? 0;

  // ideias a partir dos números
  const ideas: string[] = [];
  if (i.quiet_salons.length)
    ideas.push(
      `${i.quiet_salons.length} salão(ões) sem agendamento novo há 14 dias. Vale ligar e oferecer ajuda: salão parado costuma cancelar.`,
    );
  if (trial) ideas.push(`${trial} salão(ões) em teste. Mande uma oferta de plano antes do teste acabar.`);
  if (total && pct(a.reminders, total) < 100)
    ideas.push(`${total - a.reminders} salão(ões) estão com o lembrete anti-falta desligado. Ligar reduz as faltas.`);
  if (total && a.whatsapp < total)
    ideas.push(`${total - a.whatsapp} salão(ões) sem WhatsApp conectado. Os lembretes só chegam pelo app para quem tem conta.`);
  if (i.people.clients && pct(i.people.clients_with_account, i.people.clients) < 50)
    ideas.push(
      `Só ${pct(i.people.clients_with_account, i.people.clients)}% dos clientes têm conta no app. Incentivar o cadastro libera avisos no celular grátis.`,
    );
  if (i.appts.last_30d && pct(i.appts.no_show_30d, i.appts.last_30d) >= 10)
    ideas.push(`Faltas em ${pct(i.appts.no_show_30d, i.appts.last_30d)}% dos horários. Sugira o sinal (Pix) aos salões com mais falta.`);
  if (total && a.agent < total) ideas.push(`${total - a.agent} salão(ões) sem o atendente de IA no WhatsApp: é um adicional para vender.`);
  if (!ideas.length) ideas.push("Tudo em ordem por aqui. Continue acompanhando mês a mês.");

  return (
    <main className="flex flex-col gap-5">
      <PageHeader title="Relatório" subtitle="Como estão os salões e os usuários da plataforma, e ideias do que fazer." />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Receita mensal" value={formatPrice(mrr)} hint="licenças ativas, por mês" />
        <Stat label="Salões" value={total} hint={Object.entries(i.by_status).map(([k, n]) => `${n} ${(STATUS[k] ?? k).toLowerCase()}`).join(" · ")} />
        <Stat label="Usuários" value={i.people.users} hint={`${i.people.new_30d} novos e ${i.people.active_30d} ativos em 30 dias`} />
        <Stat
          label="Agendamentos (30 dias)"
          value={i.appts.last_30d}
          hint={`${pct(i.appts.online_30d, i.appts.created_30d)}% marcados pelo cliente`}
        />
      </div>

      <Card className="flex flex-col gap-2">
        <h2 className="font-display text-lg font-semibold">Ideias para agora</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {ideas.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-5 md:grid-cols-2">
        <Card className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-semibold">Últimos 6 meses</h2>
          <div className="flex h-36 items-end gap-2">
            {i.salons_by_month.map((m) => (
              <div key={m.month} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-xs font-medium">{m.appts}</span>
                <div className="w-full rounded-t bg-fuchsia-500/80" style={{ height: `${Math.max(2, (m.appts / maxBar) * 100)}px` }} />
                <span className="text-xs text-stone-500">{MONTH(m.month)}</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-stone-500">Barras: agendamentos atendidos ou marcados no mês.</p>
          <table className="text-sm">
            <thead>
              <tr className="text-left text-xs text-stone-500">
                <th className="font-medium">Mês</th>
                <th className="font-medium">Salões novos</th>
                <th className="font-medium">Contas novas</th>
              </tr>
            </thead>
            <tbody>
              {i.salons_by_month.map((m) => (
                <tr key={m.month}>
                  <td>{MONTH(m.month)}</td>
                  <td>{m.salons}</td>
                  <td>{m.users}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-semibold">O que os salões usam</h2>
          {[
            ["Lembrete anti-falta ligado", a.reminders],
            ["WhatsApp conectado", a.whatsapp],
            ["Atendente de IA no WhatsApp", a.agent],
            ["Campanha de retorno ligada", a.return],
            ["Com logo", a.with_logo],
            ["Endereço próprio ativo", a.own_domain],
          ].map(([label, n]) => (
            <div key={label as string} className="flex flex-col gap-1 text-sm">
              <div className="flex justify-between">
                <span>{label}</span>
                <span className="text-stone-500">
                  {n} de {total}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800">
                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct(n as number, total)}%` }} />
              </div>
            </div>
          ))}
          <h3 className="mt-2 text-sm font-semibold">Salões por plano</h3>
          <p className="text-sm text-stone-600 dark:text-stone-400">{i.by_plan.map((p) => `${p.plan}: ${p.n}`).join(" · ")}</p>
        </Card>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <Card className="flex flex-col gap-2">
          <h2 className="font-display text-lg font-semibold">Clientes e avaliações</h2>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-stone-500">Clientes cadastrados</dt>
              <dd className="font-semibold">{i.people.clients}</dd>
            </div>
            <div>
              <dt className="text-stone-500">Com conta no app</dt>
              <dd className="font-semibold">
                {i.people.clients_with_account} ({pct(i.people.clients_with_account, i.people.clients)}%)
              </dd>
            </div>
            <div>
              <dt className="text-stone-500">Avisos no celular ligados</dt>
              <dd className="font-semibold">{i.people.with_push} pessoas</dd>
            </div>
            <div>
              <dt className="text-stone-500">Nota média (30 dias)</dt>
              <dd className="font-semibold">
                {i.reviews.avg_30d ? `${i.reviews.avg_30d} ★` : "—"} · {i.reviews.count_30d} avaliações
              </dd>
            </div>
            <div>
              <dt className="text-stone-500">Desmarcados (30 dias)</dt>
              <dd className="font-semibold">{pct(i.appts.cancelled_30d, i.appts.last_30d)}%</dd>
            </div>
            <div>
              <dt className="text-stone-500">Faltas (30 dias)</dt>
              <dd className="font-semibold">{pct(i.appts.no_show_30d, i.appts.last_30d)}%</dd>
            </div>
          </dl>
        </Card>

        <Card className="flex flex-col gap-2">
          <h2 className="font-display text-lg font-semibold">Salões parados</h2>
          {i.quiet_salons.length === 0 ? (
            <p className="text-sm text-stone-500">Todos os salões tiveram agendamento novo nos últimos 14 dias. 🎉</p>
          ) : (
            <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
              {i.quiet_salons.map((s) => (
                <li key={s.id} className="flex justify-between gap-2 py-1.5">
                  <Link href={`/admin/saloes/${s.id}`} className="font-medium hover:underline">
                    {s.name}
                  </Link>
                  <span className="text-stone-500">{s.last ? `último em ${fmtDate(s.last)}` : "nunca agendou"}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="p-0">
        <h2 className="border-b border-stone-100 px-4 py-3 font-display text-lg font-semibold dark:border-stone-800">
          Salões que mais agendam (30 dias)
        </h2>
        <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
          {i.top_salons.map((s) => (
            <li key={s.slug} className="flex flex-wrap items-center gap-x-4 px-4 py-2">
              <span className="min-w-0 flex-1 font-medium">{s.name}</span>
              <span className="text-stone-500">{s.appts} agendamentos</span>
              <span className="text-stone-500">{formatPrice(s.revenue)} atendido</span>
              <span className="text-stone-500">{s.clients} clientes</span>
            </li>
          ))}
        </ul>
      </Card>
    </main>
  );
}
