import Link from "next/link";
import { Button, Card, Field, Notice, PageHeader } from "@/components/ui";
import { formatPrice } from "@/lib/format";
import { FEATURES, FEATURE_GROUPS, type Plan } from "@/lib/plans";
import { requireAdmin } from "@/lib/session";
import { savePlan } from "./actions";

export const metadata = { title: "Planos | Administração" };

const money = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ","));

export default async function AdminPlanos({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const q = await searchParams;
  const { supabase } = await requireAdmin();
  const [{ data: plans, error }, { data: licenses }] = await Promise.all([
    supabase.from("plans").select("*").order("sort_order").returns<Plan[]>(),
    supabase.from("salon_licenses").select("plan_key, status"),
  ]);
  const count = (k: string) =>
    (licenses ?? []).filter((l) => l.plan_key === k && l.status !== "cancelada").length;

  return (
    <main className="flex flex-col gap-5">
      <PageHeader
        title="Planos"
        subtitle="O que você oferece aos salões: preço, implantação, limite de equipe e recursos."
        actions={
          <Link href="/planos" target="_blank" className="text-sm font-medium text-fuchsia-700 hover:underline dark:text-fuchsia-300">
            Ver a página de vendas ›
          </Link>
        }
      />
      {q.ok && <Notice kind="success">Plano {q.ok} salvo.</Notice>}
      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {error && (
        <Notice kind="error">
          A parte de planos ainda não está no banco. Rode o arquivo planos_e_marca_propria.sql no Supabase.
        </Notice>
      )}
      <Notice>
        O valor de cada salão continua na licença dele (dá para dar desconto). Aqui é a tabela padrão. A implantação pode
        ser isentada na tela do salão, quando a negociação fechar assim.
      </Notice>

      {(plans ?? []).map((p) => (
        <Card key={p.key} id={p.key} className="scroll-mt-28">
          <form action={savePlan} className="flex flex-col gap-4">
            <input type="hidden" name="key" value={p.key} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">
                {p.name} <span className="text-sm font-normal text-stone-500">· {formatPrice(p.price_month_cents)}/mês</span>
              </h2>
              <span className="text-sm text-stone-500">
                {count(p.key)} salão{count(p.key) === 1 ? "" : "s"} neste plano
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Nome" name="name" defaultValue={p.name} required />
              <Field label="Mensal (R$)" name="price_month" inputMode="decimal" defaultValue={money(p.price_month_cents)} required />
              <Field label="Anual (R$)" name="price_year" inputMode="decimal" defaultValue={money(p.price_year_cents)} hint="Vazio = sem plano anual" />
              <Field label="Implantação (R$)" name="setup_fee" inputMode="decimal" defaultValue={money(p.setup_fee_cents)} />
              <div className="sm:col-span-2 lg:col-span-3">
                <Field label="Frase do plano" name="tagline" defaultValue={p.tagline ?? ""} maxLength={160} />
              </div>
              <Field
                label="Máx. de profissionais"
                name="max_professionals"
                type="number"
                min={1}
                max={500}
                defaultValue={p.max_professionals ?? ""}
                hint="Vazio = sem limite"
              />
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-stone-700 dark:text-stone-300">O que a implantação inclui</span>
              <textarea
                name="setup_includes"
                defaultValue={p.setup_includes ?? ""}
                maxLength={600}
                rows={2}
                className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-base dark:border-stone-700 dark:bg-stone-900"
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURE_GROUPS.map((g) => (
                <fieldset key={g} className="text-sm">
                  <legend className="mb-1 text-xs font-semibold uppercase tracking-wider text-stone-500">{g}</legend>
                  {FEATURES.filter((f) => f.group === g).map((f) => (
                    <label key={f.key} className="flex items-start gap-2 py-0.5">
                      <input type="checkbox" name="features" value={f.key} defaultChecked={p.features.includes(f.key)} className="mt-1" />
                      <span>
                        {f.label}
                        {f.soon && <span className="text-xs text-stone-400"> (em breve)</span>}
                      </span>
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="highlight" defaultChecked={p.highlight} /> Destacar como &quot;mais escolhido&quot;
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="active" defaultChecked={p.active} /> À venda
              </label>
              <Button className="ml-auto">Salvar {p.name}</Button>
            </div>
          </form>
        </Card>
      ))}
    </main>
  );
}
