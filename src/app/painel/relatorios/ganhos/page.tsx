import { lockedFeature } from "@/components/plan-lock";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AutoRefresh } from "@/components/auto-refresh";
import { PeriodPicker, periodQuery, rangeLabel } from "@/components/period-picker";
import { Card } from "@/components/ui";
import { loadCommissions, loadExceptions } from "@/lib/commissions";
import { formatPrice } from "@/lib/format";
import { resolvePeriod, type ReportQuery } from "@/lib/reports";
import { requireSalon } from "@/lib/session";
import { can } from "@/lib/permissions";
import { PrintButton } from "../print-button";
import { Statement } from "../../comissoes/statement";
import { ReportTabs } from "../report-tabs";

export const metadata = { title: "Meus ganhos | Relatórios | Agenda Inteligente" };

function Live({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone: string }) {
  return (
    <div className="relative min-w-0 overflow-hidden rounded-2xl border border-stone-200/80 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
      <span className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${tone}`} />
      <p className="text-xs font-medium uppercase tracking-wider text-stone-500">{label}</p>
      <p className="mt-1 break-words font-display text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-stone-500">{hint}</p>}
    </div>
  );
}

/** O profissional acompanha, em tempo real, o que fez e quanto ganhou (com a comissão do salão já aplicada). */
export default async function MeusGanhosPage({ searchParams }: { searchParams: Promise<ReportQuery> }) {
  const q = await searchParams;
  const { supabase, membership } = await requireSalon();
  const me = membership.professional_id;
  if (!me) redirect("/painel");
  const locked = await lockedFeature(membership.salon.id, "comissoes", "Meus ganhos");
  if (locked) return locked;
  const salon = membership.salon;
  const tz = salon.timezone;
  const period = resolvePeriod(q, tz);
  const today = period.today;

  const [[day], [s], exceptions] = await Promise.all([
    loadCommissions(supabase, salon, today, today, me),
    loadCommissions(supabase, salon, period.from, period.to, me),
    loadExceptions(supabase, me),
  ]);
  if (!s) redirect("/painel");

  return (
    <main className="flex flex-col gap-5">
      <ReportTabs on="ganhos" resumoLabel={can(membership, "agenda_equipe") ? "Salão" : "Meus atendimentos"} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Relatórios · meus ganhos</h1>
          <AutoRefresh />
        </div>
        <div className="print:hidden">
          <PrintButton />
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-stone-500">Hoje</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Live label="Serviços feitos" value={day?.count ?? 0} tone="from-sky-500 to-indigo-500" />
          <Live
            label="Meu ganho hoje"
            value={formatPrice(day?.earnedCents ?? 0)}
            hint="Já com a comissão do salão"
            tone="from-emerald-500 to-teal-500"
          />
          <Live
            label="Ainda hoje"
            value={day?.upcomingCount ?? 0}
            hint={day?.upcomingCount ? `+ ${formatPrice(day.upcomingCommissionCents)} previsto` : "Nenhum horário pela frente"}
            tone="from-fuchsia-500 to-rose-500"
          />
          {!!day?.tipsCents && (
            <Live
              label="Caixinha hoje"
              value={formatPrice(day.tipsCents)}
              hint={day.tipsCashCents ? `${formatPrice(day.tipsCashCents)} em dinheiro` : "Pix/cartão: entra no a receber"}
              tone="from-lime-500 to-emerald-500"
            />
          )}
          <Live
            label="Produzido hoje"
            value={formatPrice(day?.producedCents ?? 0)}
            hint="Valor total dos serviços"
            tone="from-amber-500 to-orange-500"
          />
        </div>
      </section>

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
            Meu ganho em {rangeLabel(period.from, period.to)}
          </p>
          <p className="font-display text-3xl font-semibold text-emerald-700 dark:text-emerald-400">
            {formatPrice(s.earnedCents)}
          </p>
          {s.tipsCents > 0 && (
            <p className="text-sm text-stone-600 dark:text-stone-400">
              + <b>{formatPrice(s.tipsCents)}</b> de caixinha ({s.tipsCount}) · fora da comissão
            </p>
          )}
        </div>
        <div className="text-right text-sm">
          <p>
            Já recebi: <b>{formatPrice(s.paidCents)}</b>
          </p>
          <p>
            A receber: <b className="text-fuchsia-700 dark:text-fuchsia-300">{formatPrice(Math.max(0, s.balanceCents))}</b>
          </p>
        </div>
      </Card>

      <PeriodPicker path="/painel/relatorios/ganhos" period={period} />
      <Statement
        s={s}
        tz={tz}
        from={period.from}
        to={period.to}
        ret={periodQuery(period)}
        owner={false}
        exceptions={exceptions}
      />
      <p className="text-xs text-stone-500">
        Dúvida sobre algum valor? Fale com o dono do salão. A comissão é calculada pela regra que ele definiu; veja os
        detalhes de cada atendimento acima.{" "}
        <Link href="/painel/agenda" className="underline">
          Ver minha agenda
        </Link>
      </p>
    </main>
  );
}
