import Link from "next/link";
import { Button, Card, Field, inputClass } from "@/components/ui";
import { ruleLabel, type ProRule, type Rule } from "@/lib/commissions";
import { formatPrice } from "@/lib/format";
import { centsToInput } from "@/lib/parse";
import { saveCommissionRules } from "./actions";

export const pctText = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));
const fixedText = (n: number | null | undefined) => (n == null ? "" : centsToInput(n));

/**
 * Lista de serviços com dois campos cada: % e R$ fixo.
 * Só % = porcentagem, só R$ = fixo, os dois = fixo + %, vazio = usa a regra de cima.
 */
export function ServiceRulesList({
  services,
  rules,
  emptyHint,
}: {
  services: { id: string; name: string; price_cents: number }[];
  rules: Map<string, Rule>;
  emptyHint: string;
}) {
  return (
    <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
      {services.map((s) => {
        const e = rules.get(s.id);
        return (
          <li key={s.id} className="grid grid-cols-2 items-center gap-2 px-3 py-2 sm:grid-cols-[1fr_7rem_7rem]">
            <input type="hidden" name="svc" value={s.id} />
            <span className="col-span-2 min-w-0 text-sm sm:col-span-1">
              {s.name} <span className="text-stone-500">({formatPrice(s.price_cents)})</span>
            </span>
            <label className="flex items-center gap-1.5 text-xs text-stone-500">
              %
              <input
                name={`svc_pct_${s.id}`}
                inputMode="decimal"
                aria-label={`Porcentagem para ${s.name}`}
                placeholder={emptyHint}
                defaultValue={e && e.mode !== "fixed" ? pctText(e.pct) : ""}
                className={`${inputClass} min-w-0 py-1.5 text-sm`}
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-stone-500">
              R$
              <input
                name={`svc_fixed_${s.id}`}
                inputMode="decimal"
                aria-label={`Valor fixo para ${s.name}`}
                placeholder={emptyHint}
                defaultValue={e && e.mode !== "pct" ? fixedText(e.fixed_cents) : ""}
                className={`${inputClass} min-w-0 py-1.5 text-sm`}
              />
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/** Como o profissional ganha: % do serviço, valor fixo ou os dois, % dos produtos e exceções por serviço. */
export function CommissionRulesCard({
  professionalId,
  rule,
  services,
  exceptions,
  house,
}: {
  professionalId: string;
  rule: ProRule | null;
  services: { id: string; name: string; price_cents: number }[];
  exceptions: Map<string, Rule>;
  /** regra padrão da casa, para mostrar o que vale quando os campos ficam vazios */
  house: { rule: Rule | null; productPct: number | null };
}) {
  return (
    <Card id="comissao">
      <form action={saveCommissionRules} className="flex flex-col gap-4">
        <input type="hidden" name="professional_id" value={professionalId} />
        <div>
          <h2 className="font-display text-lg font-semibold">Comissão</h2>
          <p className="text-xs text-stone-500">
            Preencha só a %, só o valor fixo, ou os dois (fixo + %). Deixe vazio para usar a{" "}
            <Link href="/painel/comissoes/regras" className="underline">
              regra da casa
            </Link>{" "}
            ({house.rule ? ruleLabel(house.rule) : "ainda não definida"}). Mudou a regra? Vale para os próximos
            atendimentos: os que já terminaram ficam com o valor da época.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field
            label="Porcentagem do serviço (%)"
            name="pct"
            inputMode="decimal"
            placeholder="Ex.: 40"
            defaultValue={rule?.mode && rule.mode !== "fixed" ? pctText(rule.pct) : ""}
          />
          <Field
            label="Valor fixo por atendimento (R$)"
            name="fixed"
            inputMode="decimal"
            placeholder="Ex.: 15,00"
            defaultValue={rule?.mode && rule.mode !== "pct" ? fixedText(rule.fixed_cents) : ""}
          />
          <Field
            label="Comissão sobre produtos (%)"
            name="product_pct"
            inputMode="decimal"
            placeholder={house.productPct != null ? `Casa: ${pctText(house.productPct)}` : "Ex.: 10"}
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
              Ex.: barba paga R$ 15 fixo e coloração paga 30%. Vazio = usa a regra de cima.
            </p>
            <ServiceRulesList services={services} rules={exceptions} emptyHint="—" />
          </details>
        )}
        <Button className="self-start">Salvar comissão</Button>
      </form>
    </Card>
  );
}
