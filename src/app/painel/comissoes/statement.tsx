import { Avatar, Button, Card, Field, GhostButton, Stat } from "@/components/ui";
import { ruleLabel, shortRule, type ProSummary, type Rule } from "@/lib/commissions";
import { formatPrice } from "@/lib/format";
import { centsToInput } from "@/lib/parse";
import { formatTime } from "@/lib/time";
import { addPayout, deletePayout } from "./actions";

const dayShort = (d: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(
    new Date(`${d}T12:00:00Z`),
  );
const dateTime = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: tz }).format(new Date(iso));

/** Extrato de comissão de um profissional no período: o que fez, quanto ganhou, quanto já recebeu. */
export function Statement({
  s,
  tz,
  from,
  to,
  ret,
  owner,
  exceptions,
}: {
  s: ProSummary;
  tz: string;
  from: string;
  to: string;
  /** query string do período, para voltar à mesma tela depois de salvar */
  ret: string;
  owner: boolean;
  exceptions: { service: string; rule: Rule }[];
}) {
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat
          label="Atendimentos"
          value={s.count}
          hint={s.byPackage ? `${s.byPackage} de pacote` : s.upcomingCount ? `${s.upcomingCount} ainda por vir` : undefined}
        />
        <Stat label="Produzido" value={formatPrice(s.producedCents)} hint="Valor dos serviços feitos" />
        <Stat
          label="Ganho do profissional"
          value={<span className="text-emerald-700 dark:text-emerald-400">{formatPrice(s.earnedCents)}</span>}
          hint={
            s.productCommissionCents
              ? `${formatPrice(s.serviceCommissionCents)} serviços + ${formatPrice(s.productCommissionCents)} produtos`
              : "Comissão já aplicada"
          }
        />
        <Stat label="Ficou para o salão" value={formatPrice(Math.max(0, s.salonCents))} hint="Serviços menos a comissão" />
        <Stat label="Já pago" value={formatPrice(s.paidCents)} hint={s.payouts.length ? `${s.payouts.length} pagamento(s)` : "Nenhum ainda"} />
        <Stat
          label={s.balanceCents >= 0 ? "A receber" : "Pago a mais"}
          value={
            <span className={s.balanceCents > 0 ? "text-fuchsia-700 dark:text-fuchsia-300" : ""}>
              {formatPrice(Math.abs(s.balanceCents))}
            </span>
          }
        />
      </div>

      {s.upcomingCount > 0 && (
        <p className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900 dark:border-brand-900 dark:bg-brand-950 dark:text-brand-200">
          Ainda por vir neste período: <b>{s.upcomingCount}</b> atendimento(s), que podem render mais{" "}
          <b>{formatPrice(s.upcomingCommissionCents)}</b> de comissão.
        </p>
      )}

      <Card className="flex flex-col gap-1 text-sm">
        <h2 className="font-display text-lg font-semibold">Regra de comissão</h2>
        <p>
          Serviços: <b>{ruleLabel(s.rule)}</b>
          {s.rule?.product_pct != null && (
            <>
              {" "}
              · Produtos vendidos: <b>{String(s.rule.product_pct).replace(".", ",")}%</b>
            </>
          )}
        </p>
        {exceptions.length > 0 && (
          <p className="text-stone-600 dark:text-stone-400">
            Exceções: {exceptions.map((e) => `${e.service} (${shortRule(e.rule)})`).join(" · ")}
          </p>
        )}
        {s.missingRule > 0 && (
          <p className="text-amber-700 dark:text-amber-400">
            {s.missingRule} atendimento(s) sem regra de comissão: contam como R$ 0,00.
          </p>
        )}
      </Card>

      <Card className="p-0">
        <h2 className="px-4 pt-4 font-display text-lg font-semibold sm:px-5">Atendimentos feitos</h2>
        {s.lines.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="text-left text-xs uppercase tracking-wider text-stone-500">
                <tr className="border-b border-stone-100 dark:border-stone-800">
                  <th className="px-4 py-2 font-medium sm:px-5">Quando</th>
                  <th className="px-2 py-2 font-medium">Serviço</th>
                  <th className="px-2 py-2 font-medium">Cliente</th>
                  <th className="px-2 py-2 text-right font-medium">Valor</th>
                  <th className="px-2 py-2 text-right font-medium">Regra</th>
                  <th className="px-4 py-2 text-right font-medium sm:px-5">Comissão</th>
                </tr>
              </thead>
              <tbody>
                {s.lines.map((l) => (
                  <tr key={l.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                    <td className="whitespace-nowrap px-4 py-2 tabular-nums sm:px-5">
                      {dayShort(l.day)} {formatTime(l.starts_at, tz)}
                    </td>
                    <td className="px-2 py-2">
                      {l.service}
                      {l.byPackage && <span className="ml-1 text-[11px] text-stone-500">(pacote)</span>}
                    </td>
                    <td className="max-w-[10rem] truncate px-2 py-2 text-stone-600 dark:text-stone-400">{l.client}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{formatPrice(l.priceCents)}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right text-xs text-stone-500">{shortRule(l.rule)}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-right font-semibold tabular-nums sm:px-5">
                      {l.commissionCents != null ? formatPrice(l.commissionCents) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-stone-200 font-semibold dark:border-stone-700">
                  <td className="px-4 py-2 sm:px-5" colSpan={3}>
                    Total
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{formatPrice(s.producedCents)}</td>
                  <td />
                  <td className="px-4 py-2 text-right tabular-nums sm:px-5">{formatPrice(s.serviceCommissionCents)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="px-4 pb-4 pt-2 text-sm text-stone-500 sm:px-5">Nenhum atendimento feito no período.</p>
        )}
      </Card>

      {(s.sales.length > 0 || s.rule?.product_pct != null) && (
        <Card className="p-0">
          <h2 className="px-4 pt-4 font-display text-lg font-semibold sm:px-5">Produtos vendidos</h2>
          {s.sales.length ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[440px] text-sm">
                <thead className="text-left text-xs uppercase tracking-wider text-stone-500">
                  <tr className="border-b border-stone-100 dark:border-stone-800">
                    <th className="px-4 py-2 font-medium sm:px-5">Dia</th>
                    <th className="px-2 py-2 font-medium">Produto</th>
                    <th className="px-2 py-2 text-right font-medium">Qtd.</th>
                    <th className="px-2 py-2 text-right font-medium">Total</th>
                    <th className="px-4 py-2 text-right font-medium sm:px-5">Comissão</th>
                  </tr>
                </thead>
                <tbody>
                  {s.sales.map((v) => (
                    <tr key={v.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                      <td className="px-4 py-2 tabular-nums sm:px-5">{dateTime(v.created_at, tz)}</td>
                      <td className="px-2 py-2">{v.product_name}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{Math.abs(v.quantity)}</td>
                      <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{formatPrice(v.totalCents)}</td>
                      <td className="whitespace-nowrap px-4 py-2 text-right font-semibold tabular-nums sm:px-5">
                        {formatPrice(v.commissionCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-4 pb-4 pt-2 text-sm text-stone-500 sm:px-5">Nenhum produto vendido no período.</p>
          )}
        </Card>
      )}

      <Card className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-semibold">Pagamentos de comissão</h2>
        {s.payouts.length ? (
          <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {s.payouts.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <b>{formatPrice(p.amount_cents)}</b> em {dateTime(p.paid_at, tz)}
                  {p.method ? ` · ${p.method}` : ""}
                  <span className="block text-xs text-stone-500">
                    Referente a {dayShort(p.period_from)} a {dayShort(p.period_to)}
                    {p.note ? ` · ${p.note}` : ""}
                  </span>
                </span>
                {owner && (
                  <form action={deletePayout} className="print:hidden">
                    <input type="hidden" name="professional_id" value={s.id} />
                    <input type="hidden" name="payout_id" value={p.id} />
                    <input type="hidden" name="ret" value={ret} />
                    <GhostButton className="text-xs">Desfazer</GhostButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-stone-500">Nenhum pagamento registrado para este período.</p>
        )}

        {owner && (
          <form
            action={addPayout}
            className="grid gap-3 border-t border-stone-200 pt-3 sm:grid-cols-2 print:hidden dark:border-stone-800"
          >
            <input type="hidden" name="professional_id" value={s.id} />
            <input type="hidden" name="de" value={from} />
            <input type="hidden" name="ate" value={to} />
            <input type="hidden" name="ret" value={ret} />
            <Field
              label="Valor pago (R$)"
              name="amount"
              inputMode="decimal"
              defaultValue={s.balanceCents > 0 ? centsToInput(s.balanceCents) : ""}
              required
            />
            <Field label="Forma de pagamento" name="method" placeholder="Pix, dinheiro..." />
            <div className="sm:col-span-2">
              <Field label="Observação (opcional)" name="note" />
            </div>
            <Button className="self-start">Registrar pagamento</Button>
            <p className="self-center text-xs text-stone-500 sm:col-span-1">
              O profissional vê este pagamento em &quot;Relatórios › Meus ganhos&quot;.
            </p>
          </form>
        )}
      </Card>
    </div>
  );
}

export function ProHeader({ name, photo }: { name: string; photo: string | null }) {
  return (
    <span className="flex items-center gap-3">
      <Avatar name={name} src={photo} size={44} />
      <span className="font-display text-3xl font-semibold">{name}</span>
    </span>
  );
}
