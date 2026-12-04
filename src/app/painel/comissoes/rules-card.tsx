import { Button, Card, Field, inputClass, Select } from "@/components/ui";
import type { ProRule, Rule } from "@/lib/commissions";
import { formatPrice } from "@/lib/format";
import { centsToInput } from "@/lib/parse";
import { saveCommissionRules } from "./actions";

const pctText = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));

/** Como o profissional ganha: % do serviço ou valor fixo, % dos produtos e exceções por serviço. */
export function CommissionRulesCard({
  professionalId,
  rule,
  services,
  exceptions,
}: {
  professionalId: string;
  rule: ProRule | null;
  services: { id: string; name: string; price_cents: number }[];
  exceptions: Map<string, Rule>;
}) {
  return (
    <Card id="comissao">
      <form action={saveCommissionRules} className="flex flex-col gap-4">
        <input type="hidden" name="professional_id" value={professionalId} />
        <div>
          <h2 className="font-display text-lg font-semibold">Comissão</h2>
          <p className="text-xs text-stone-500">
            O profissional vê o próprio extrato em &quot;Relatórios › Meus ganhos&quot;. Mudou a regra? Vale para os cálculos dos períodos
            ainda não pagos.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Como ele ganha nos serviços" name="mode" defaultValue={rule?.mode ?? "none"}>
            <option value="none">Sem comissão</option>
            <option value="pct">Porcentagem do valor do serviço</option>
            <option value="fixed">Valor fixo por atendimento</option>
          </Select>
          <Field
            label="Porcentagem (%)"
            name="pct"
            inputMode="decimal"
            placeholder="Ex.: 40"
            defaultValue={pctText(rule?.pct)}
            hint="Usada se escolher porcentagem."
          />
          <Field
            label="Valor fixo por atendimento (R$)"
            name="fixed"
            inputMode="decimal"
            placeholder="Ex.: 15,00"
            defaultValue={rule?.fixed_cents != null ? centsToInput(rule.fixed_cents) : ""}
            hint="Usado se escolher valor fixo."
          />
          <Field
            label="Comissão sobre produtos vendidos (%)"
            name="product_pct"
            inputMode="decimal"
            placeholder="Ex.: 10"
            defaultValue={pctText(rule?.product_pct)}
            hint="Vendas do Estoque marcadas com o nome dele."
          />
        </div>

        {services.length > 0 && (
          <details className="group rounded-xl border border-stone-200 dark:border-stone-800" open={exceptions.size > 0}>
            <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-sm font-medium">
              <span>Exceções por serviço {exceptions.size ? `(${exceptions.size})` : ""}</span>
              <span className="text-stone-400 transition group-open:rotate-90">›</span>
            </summary>
            <p className="px-3 text-xs text-stone-500">
              Ex.: manicure paga R$ 15 fixo e coloração paga 30%. Deixe em &quot;Regra padrão&quot; para usar a regra de cima.
            </p>
            <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
              {services.map((s) => {
                const e = exceptions.get(s.id);
                return (
                  <li key={s.id} className="grid grid-cols-[1fr_auto] items-center gap-2 px-3 py-2 sm:grid-cols-[1fr_11rem_7rem]">
                    <input type="hidden" name="svc" value={s.id} />
                    <span className="col-span-2 min-w-0 text-sm sm:col-span-1">
                      {s.name} <span className="text-stone-500">({formatPrice(s.price_cents)})</span>
                    </span>
                    <select name={`svc_mode_${s.id}`} defaultValue={e?.mode ?? ""} className={`${inputClass} py-1.5 text-sm`}>
                      <option value="">Regra padrão</option>
                      <option value="pct">Porcentagem (%)</option>
                      <option value="fixed">Valor fixo (R$)</option>
                    </select>
                    <input
                      name={`svc_value_${s.id}`}
                      inputMode="decimal"
                      aria-label={`Valor para ${s.name}`}
                      placeholder="—"
                      defaultValue={
                        e ? (e.mode === "fixed" ? centsToInput(e.fixed_cents ?? 0) : pctText(e.pct)) : ""
                      }
                      className={`${inputClass} py-1.5 text-sm`}
                    />
                  </li>
                );
              })}
            </ul>
          </details>
        )}
        <Button className="self-start">Salvar comissão</Button>
      </form>
    </Card>
  );
}
