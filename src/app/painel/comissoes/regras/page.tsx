import { lockedFeature } from "@/components/plan-lock";
import { Button, Card, Field, Notice, PageHeader, Select } from "@/components/ui";
import { loadRules } from "@/lib/commissions";
import { centsToInput } from "@/lib/parse";
import { requireOwner } from "@/lib/session";
import { saveHouseRules } from "../actions";
import { pctText, ServiceRulesList } from "../rules-card";

export const metadata = { title: "Regras da casa | Agenda Inteligente" };

export default async function RegrasDaCasaPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const q = await searchParams;
  const { supabase, membership } = await requireOwner();
  const locked = await lockedFeature(membership.salon.id, "comissoes", "Comissões");
  if (locked) return locked;
  const salonId = membership.salon.id;
  const [rules, { data: services }] = await Promise.all([
    loadRules(supabase, salonId),
    supabase
      .from("services")
      .select("id, name, price_cents")
      .eq("salon_id", salonId)
      .eq("active", true)
      .order("name")
      .returns<{ id: string; name: string; price_cents: number }[]>(),
  ]);
  const h = rules.house;

  return (
    <main className="flex flex-col gap-5">
      <PageHeader
        back={{ href: "/painel/comissoes", label: "Comissões" }}
        title="Regras da casa"
        subtitle="O padrão de comissão do salão, para quem não tem regra própria"
      />
      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {q.ok && <Notice kind="success">Regras da casa salvas. Valem para os próximos atendimentos.</Notice>}

      <Card className="flex flex-col gap-2 text-sm">
        <h2 className="font-display text-lg font-semibold">Qual regra vale primeiro</h2>
        <ol className="list-decimal space-y-1 pl-5 text-stone-600 dark:text-stone-400">
          <li>A exceção do profissional para aquele serviço (na página dele, em Equipe).</li>
          <li>A regra geral do profissional (também na página dele).</li>
          <li>A regra da casa para aquele serviço (aqui embaixo).</li>
          <li>O padrão da casa (aqui embaixo).</li>
        </ol>
        <p className="text-xs text-stone-500">
          Quando um atendimento termina, o valor da comissão fica gravado nele. Se você mudar uma regra depois, os
          atendimentos antigos não mudam.
        </p>
      </Card>

      <form action={saveHouseRules} className="flex flex-col gap-5">
        <Card className="flex flex-col gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">Padrão da casa nos serviços</h2>
            <p className="text-xs text-stone-500">
              Preencha só a %, só o valor fixo, ou os dois (fixo + %). Vazio = sem padrão.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Porcentagem do serviço (%)"
              name="pct"
              inputMode="decimal"
              placeholder="Ex.: 50"
              defaultValue={h?.mode && h.mode !== "fixed" ? pctText(h.pct) : ""}
            />
            <Field
              label="Valor fixo por atendimento (R$)"
              name="fixed"
              inputMode="decimal"
              placeholder="Ex.: 10,00"
              defaultValue={h?.mode && h.mode !== "pct" && h.fixed_cents != null ? centsToInput(h.fixed_cents) : ""}
            />
          </div>
        </Card>

        {(services ?? []).length > 0 && (
          <Card className="flex flex-col gap-1 p-0 pt-4">
            <div className="px-4 sm:px-5">
              <h2 className="font-display text-lg font-semibold">Regra da casa por serviço</h2>
              <p className="text-xs text-stone-500">
                Ex.: sobrancelha R$ 12 fixo para qualquer profissional. Vale para quem não tem regra própria. Vazio =
                usa o padrão da casa.
              </p>
            </div>
            <ServiceRulesList services={services ?? []} rules={rules.houseByService} emptyHint="—" />
          </Card>
        )}

        <Card className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-semibold">Produtos e cortesias</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Comissão padrão sobre produtos (%)"
              name="product_pct"
              inputMode="decimal"
              placeholder="Ex.: 10"
              defaultValue={pctText(h?.product_pct)}
              hint="Para quem não tem % própria de produtos."
            />
            <Select label="A % dos produtos é calculada sobre" name="product_base" defaultValue={h?.product_base ?? "price"}>
              <option value="price">O preço de venda</option>
              <option value="margin">O lucro (venda menos o custo)</option>
            </Select>
            <Field
              label="Comissão em atendimento cortesia/permuta (R$)"
              name="courtesy"
              inputMode="decimal"
              placeholder="0,00"
              defaultValue={h?.courtesy_cents ? centsToInput(h.courtesy_cents) : ""}
              hint="Vazio = R$ 0,00. Marque a cortesia no extrato do profissional."
            />
          </div>
        </Card>

        <Button className="self-start">Salvar regras da casa</Button>
      </form>
    </main>
  );
}
