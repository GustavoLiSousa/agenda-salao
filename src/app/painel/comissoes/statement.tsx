import { Avatar, Button, Card, Field, GhostButton, Select, Stat } from "@/components/ui";
import { ADJUSTMENT_LABEL, ruleLabel, shortRule, SOURCE_LABEL, type ProSummary, type Rule } from "@/lib/commissions";
import { formatPrice } from "@/lib/format";
import { centsToInput } from "@/lib/parse";
import { formatTime } from "@/lib/time";
import { addAdjustment, addPayout, deleteAdjustment, deletePayout, toggleCourtesy } from "./actions";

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
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const adjDefaultDay = today < from ? from : today > to ? to : today;
  const pctTxt = (n: number) => `${String(n).replace(".", ",")}%`;
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat
          label="Atendimentos"
          value={s.count}
          hint={
            [
              s.byPackage ? `${s.byPackage} de pacote` : "",
              s.courtesyCount ? `${s.courtesyCount} cortesia` : "",
              !s.byPackage && !s.courtesyCount && s.upcomingCount ? `${s.upcomingCount} ainda por vir` : "",
            ]
              .filter(Boolean)
              .join(" · ") || undefined
          }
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
        {s.tipsCents > 0 && (
          <Stat
            label="Caixinhas"
            value={<span className="text-emerald-700 dark:text-emerald-400">{formatPrice(s.tipsCents)}</span>}
            hint={[
              `${s.tipsCount} ${s.tipsCount === 1 ? "caixinha" : "caixinhas"}, 100% do profissional`,
              s.tipsCashCents ? `${formatPrice(s.tipsCashCents)} em dinheiro (já com ele)` : "",
              s.tipsToPassCents ? `${formatPrice(s.tipsToPassCents)} no Pix/cartão (entra no a receber)` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          />
        )}
        <Stat
          label="Já pago"
          value={formatPrice(s.paidCents)}
          hint={s.payouts.length ? `${s.payouts.length} pagamento(s)` : "Nenhum ainda"}
        />
        <Stat
          label={s.balanceCents >= 0 ? "A receber" : "Pago a mais"}
          hint={
            s.deductionsCents || s.bonusCents || s.tipsToPassCents
              ? `Já com ${[
                  s.deductionsCents ? `− ${formatPrice(s.deductionsCents)} de vales` : "",
                  s.bonusCents ? `+ ${formatPrice(s.bonusCents)} de bônus` : "",
                  s.tipsToPassCents ? `+ ${formatPrice(s.tipsToPassCents)} de caixinha` : "",
                ]
                  .filter(Boolean)
                  .join(" e ")}`
              : undefined
          }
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
          Serviços:{" "}
          <b>
            {s.rule?.mode
              ? ruleLabel({ mode: s.rule.mode, pct: s.rule.pct, fixed_cents: s.rule.fixed_cents })
              : "regra da casa"}
          </b>
          {s.productPct != null && (
            <>
              {" "}
              · Produtos vendidos: <b>{pctTxt(s.productPct)}</b>
              {s.productBase === "margin" ? " do lucro" : " da venda"}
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
            {s.missingRule} atendimento(s) sem regra de comissão: contam como R$ 0,00 até você criar uma regra.
          </p>
        )}
        <p className="text-xs text-stone-500">
          O valor de cada atendimento fica gravado quando ele termina: mudar a regra depois não muda o que já foi feito.
        </p>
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
                      {l.courtesy && (
                        <span className="ml-1 rounded bg-amber-100 px-1 text-[11px] text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                          cortesia
                        </span>
                      )}
                      {owner && (
                        <form action={toggleCourtesy} className="inline print:hidden">
                          <input type="hidden" name="professional_id" value={s.id} />
                          <input type="hidden" name="appointment_id" value={l.id} />
                          <input type="hidden" name="ret" value={ret} />
                          <input type="hidden" name="on" value={l.courtesy ? "0" : "1"} />
                          <button className="ml-1.5 text-[11px] text-stone-500 underline underline-offset-2 hover:text-stone-900 dark:hover:text-stone-100">
                            {l.courtesy ? "tirar cortesia" : "cortesia?"}
                          </button>
                        </form>
                      )}
                    </td>
                    <td className="max-w-[10rem] truncate px-2 py-2 text-stone-600 dark:text-stone-400">{l.client}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">
                      {l.courtesy ? (
                        <s className="text-stone-400">{formatPrice(l.priceCents)}</s>
                      ) : l.discountCents ? (
                        <>
                          {formatPrice(l.priceCents - l.discountCents)}
                          <span className="block text-[10px] text-amber-700 dark:text-amber-400">
                            − {formatPrice(l.discountCents)} desc.
                          </span>
                        </>
                      ) : (
                        formatPrice(l.priceCents)
                      )}
                    </td>
                    <td
                      className="whitespace-nowrap px-2 py-2 text-right text-xs text-stone-500"
                      title={l.rule?.source ? SOURCE_LABEL[l.rule.source] : undefined}
                    >
                      {shortRule(l.rule)}
                      {l.rule?.source === "house" || l.rule?.source === "house_service" ? (
                        <span className="block text-[10px]">da casa</span>
                      ) : null}
                    </td>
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

      {(s.sales.length > 0 || s.productPct != null) && (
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

      {(owner || s.adjustments.length > 0) && (
        <Card className="flex flex-col gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">Vales, descontos e bônus</h2>
            <p className="text-xs text-stone-500">Vales e descontos saem do saldo a receber; bônus somam.</p>
          </div>
          {s.adjustments.length ? (
            <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
              {s.adjustments.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <b className={a.kind === "bonus" ? "text-emerald-700 dark:text-emerald-400" : ""}>
                      {a.kind === "bonus" ? "+" : "−"} {formatPrice(a.amount_cents)}
                    </b>{" "}
                    · {ADJUSTMENT_LABEL[a.kind]} em {dayShort(a.day)}
                    {a.note && <span className="block text-xs text-stone-500">{a.note}</span>}
                  </span>
                  {owner && (
                    <form action={deleteAdjustment} className="print:hidden">
                      <input type="hidden" name="professional_id" value={s.id} />
                      <input type="hidden" name="adjustment_id" value={a.id} />
                      <input type="hidden" name="ret" value={ret} />
                      <GhostButton className="text-xs">Desfazer</GhostButton>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-stone-500">Nenhum lançamento neste período.</p>
          )}
          {owner && (
            <form
              action={addAdjustment}
              className="grid gap-3 border-t border-stone-200 pt-3 sm:grid-cols-3 print:hidden dark:border-stone-800"
            >
              <input type="hidden" name="professional_id" value={s.id} />
              <input type="hidden" name="ret" value={ret} />
              <Select label="Tipo" name="kind" defaultValue="vale">
                <option value="vale">{ADJUSTMENT_LABEL.vale}</option>
                <option value="desconto">{ADJUSTMENT_LABEL.desconto}</option>
                <option value="bonus">{ADJUSTMENT_LABEL.bonus}</option>
              </Select>
              <Field label="Valor (R$)" name="amount" inputMode="decimal" placeholder="Ex.: 50,00" required />
              <Field label="Dia" name="day" type="date" defaultValue={adjDefaultDay} required />
              <div className="sm:col-span-3">
                <Field label="Observação (opcional)" name="note" />
              </div>
              <Button className="self-start">Lançar</Button>
            </form>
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
