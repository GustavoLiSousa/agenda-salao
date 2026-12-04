import Link from "next/link";
import { PeriodPicker, periodQuery, rangeLabel } from "@/components/period-picker";
import { Avatar, Card, Stat } from "@/components/ui";
import { loadCommissions, shortRule } from "@/lib/commissions";
import { formatPrice } from "@/lib/format";
import { resolvePeriod, type ReportQuery } from "@/lib/reports";
import { requirePermission } from "@/lib/session";
import { PrintButton } from "../relatorios/print-button";

export const metadata = { title: "Comissões | Agenda Inteligente" };

export default async function ComissoesPage({ searchParams }: { searchParams: Promise<ReportQuery> }) {
  const q = await searchParams;
  const { supabase, membership } = await requirePermission("faturamento");
  const salon = membership.salon;
  const period = resolvePeriod(q, salon.timezone);
  const list = await loadCommissions(supabase, salon, period.from, period.to);
  const qs = periodQuery(period);
  const owner = membership.role === "owner";

  const sum = (f: (p: (typeof list)[number]) => number) => list.reduce((t, p) => t + f(p), 0);
  const earned = sum((p) => p.earnedCents);
  const paid = sum((p) => p.paidCents);
  const produced = sum((p) => p.producedCents);
  const products = sum((p) => p.productSalesCents);
  // o que sobra para o estabelecimento depois de pagar todas as comissões (serviços + produtos)
  const salonKeeps = produced + products - earned;
  const noRule = list.filter((p) => !p.rule && p.count > 0);

  return (
    <main className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Comissões</h1>
          <p className="text-sm text-stone-500">{rangeLabel(period.from, period.to)} · quanto cada profissional ganhou</p>
        </div>
        <div className="print:hidden">
          <PrintButton />
        </div>
      </div>

      <PeriodPicker path="/painel/comissoes" period={period} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Produzido pela equipe" value={formatPrice(produced)} />
        <Stat label="Comissões do período" value={formatPrice(earned)} />
        <Stat label="Já pago" value={formatPrice(paid)} />
        <Stat
          label="Falta pagar"
          value={<span className="text-fuchsia-700 dark:text-fuchsia-300">{formatPrice(Math.max(0, earned - paid))}</span>}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 dark:border-emerald-900 dark:bg-emerald-950/40">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            Fica para o estabelecimento
          </p>
          <p className="text-sm text-emerald-900/80 dark:text-emerald-200/80">
            Depois de pagar todas as comissões do período
            {products ? ` (serviços ${formatPrice(produced)} + produtos ${formatPrice(products)} − comissões ${formatPrice(earned)})` : ` (${formatPrice(produced)} − ${formatPrice(earned)})`}
          </p>
        </div>
        <p className="font-display text-3xl font-semibold tabular-nums text-emerald-800 dark:text-emerald-200">
          {formatPrice(salonKeeps)}
        </p>
      </div>

      {owner && noRule.length > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Sem comissão definida: {noRule.map((p) => p.name).join(", ")}. Defina na página de cada profissional, em
          Equipe.
        </p>
      )}

      <Card className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-stone-500">
              <tr className="border-b border-stone-100 dark:border-stone-800">
                <th className="px-4 py-3 font-medium sm:px-5">Profissional</th>
                <th className="px-2 py-3 text-right font-medium">Atend.</th>
                <th className="px-2 py-3 text-right font-medium">Produzido</th>
                <th className="px-2 py-3 text-right font-medium">Comissão</th>
                <th className="px-2 py-3 text-right font-medium">Fica p/ salão</th>
                <th className="px-2 py-3 text-right font-medium">Pago</th>
                <th className="px-4 py-3 text-right font-medium sm:px-5">A receber</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                  <td className="px-4 py-3 sm:px-5">
                    <Link href={`/painel/comissoes/${p.id}?${qs}`} className="flex items-center gap-2">
                      <Avatar name={p.name} src={p.photo_url} size={30} />
                      <span>
                        <span className="block font-medium underline-offset-2 hover:underline">{p.name}</span>
                        <span className="block text-[11px] text-stone-500">
                          {p.rule ? shortRule(p.rule) : "sem regra"}
                          {p.rule?.product_pct != null ? ` · produtos ${String(p.rule.product_pct).replace(".", ",")}%` : ""}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums">{p.count}</td>
                  <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{formatPrice(p.producedCents)}</td>
                  <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">
                    {formatPrice(p.earnedCents)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                    {formatPrice(p.producedCents + p.productSalesCents - p.earnedCents)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums text-stone-500">
                    {formatPrice(p.paidCents)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums sm:px-5">
                    {formatPrice(p.balanceCents)}
                  </td>
                </tr>
              ))}
              {!list.length && (
                <tr>
                  <td colSpan={7} className="px-5 py-6 text-center text-stone-500">
                    Nenhum profissional cadastrado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-xs text-stone-500 print:hidden">
        Toque no nome para ver o extrato completo, salvar em PDF para o profissional e registrar o pagamento. Sessões de
        pacote entram pelo preço do serviço. Cada profissional vê o próprio extrato em &quot;Relatórios › Meus ganhos&quot;.
      </p>
    </main>
  );
}
