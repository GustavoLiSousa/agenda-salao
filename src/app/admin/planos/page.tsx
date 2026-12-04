import Link from "next/link";
import { Button, Card, Field, Notice, PageHeader } from "@/components/ui";
import { formatPrice } from "@/lib/format";
import { FEATURES, FEATURE_GROUPS, type Plan } from "@/lib/plans";
import { requireAdmin } from "@/lib/session";
import { savePlan } from "./actions";
import { PlanTabs } from "./plan-tabs";

export const metadata = { title: "Planos | Administração" };

const money = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ","));

// Arte de cada plano (cores) na ordem em que aparecem
const ART = [
  "from-sky-500 via-cyan-500 to-emerald-400",
  "from-fuchsia-600 via-rose-500 to-orange-400",
  "from-violet-700 via-fuchsia-600 to-amber-400",
  "from-stone-800 via-stone-700 to-stone-500",
];

export default async function AdminPlanos({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erro?: string; plano?: string }>;
}) {
  const q = await searchParams;
  const { supabase } = await requireAdmin();
  const [{ data: plans, error }, { data: licenses }] = await Promise.all([
    supabase.from("plans").select("*").order("sort_order").returns<Plan[]>(),
    supabase.from("salon_licenses").select("plan_key, status"),
  ]);
  const list = plans ?? [];
  const current = list.find((p) => p.key === q.plano) ?? list[0] ?? null;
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

      {/* Cartões com a arte de cada plano: toque para editar */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((p, i) => {
          const on = p.key === current?.key;
          return (
            <Link
              key={p.key}
              href={`/admin/planos?plano=${p.key}`}
              replace
              className={`relative isolate flex min-h-40 flex-col justify-between overflow-hidden rounded-3xl p-5 text-white shadow-lg transition ${
                on ? "ring-4 ring-fuchsia-300 ring-offset-2 dark:ring-offset-stone-950" : "opacity-90 hover:opacity-100"
              } ${p.active ? "" : "grayscale"}`}
            >
              <span className={`absolute inset-0 -z-10 bg-gradient-to-br ${ART[i % ART.length]}`} />
              <span className="absolute -right-10 -top-10 -z-10 h-40 w-40 rounded-full bg-white/15 blur-2xl" />
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.25em] text-white/80">Plano</p>
                  <h2 className="font-display text-2xl font-semibold">{p.name}</h2>
                </div>
                <span className="flex flex-col items-end gap-1">
                  {p.highlight && (
                    <span className="rounded-full bg-white/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                      Mais escolhido
                    </span>
                  )}
                  {!p.active && (
                    <span className="rounded-full bg-black/30 px-2 py-0.5 text-[10px] font-bold uppercase">Fora de venda</span>
                  )}
                </span>
              </div>
              {p.tagline && <p className="line-clamp-2 text-sm text-white/85">{p.tagline}</p>}
              <div className="flex items-end justify-between gap-2">
                <p>
                  <span className="font-display text-3xl font-semibold">{formatPrice(p.price_month_cents)}</span>
                  <span className="text-sm text-white/80">/mês</span>
                </p>
                <p className="text-right text-xs text-white/85">
                  {p.features.length} recursos
                  <br />
                  {count(p.key)} salão{count(p.key) === 1 ? "" : "s"}
                </p>
              </div>
            </Link>
          );
        })}
      </div>

      {current && (
        <Card id={current.key} className="scroll-mt-28">
          <form action={savePlan} className="flex flex-col gap-4">
            <input type="hidden" name="key" value={current.key} />
            <h2 className="font-display text-xl font-semibold">Editar plano {current.name}</h2>
            <PlanTabs
              name={current.name}
              count={current.features.length}
              dados={
                <div className="flex flex-col gap-4">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Field label="Nome" name="name" defaultValue={current.name} required />
                    <Field label="Mensal (R$)" name="price_month" inputMode="decimal" defaultValue={money(current.price_month_cents)} required />
                    <Field label="Anual (R$)" name="price_year" inputMode="decimal" defaultValue={money(current.price_year_cents)} hint="Vazio = sem plano anual" />
                    <Field label="Implantação (R$)" name="setup_fee" inputMode="decimal" defaultValue={money(current.setup_fee_cents)} />
                    <div className="sm:col-span-2 lg:col-span-3">
                      <Field label="Frase do plano" name="tagline" defaultValue={current.tagline ?? ""} maxLength={160} />
                    </div>
                    <Field
                      label="Máx. de profissionais"
                      name="max_professionals"
                      type="number"
                      min={1}
                      max={500}
                      defaultValue={current.max_professionals ?? ""}
                      hint="Vazio = sem limite"
                    />
                  </div>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-stone-700 dark:text-stone-300">O que a implantação inclui</span>
                    <textarea
                      name="setup_includes"
                      defaultValue={current.setup_includes ?? ""}
                      maxLength={600}
                      rows={2}
                      className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-base dark:border-stone-700 dark:bg-stone-900"
                    />
                  </label>
                  <div className="flex flex-wrap items-center gap-4 text-sm">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="highlight" defaultChecked={current.highlight} /> Destacar como &quot;mais escolhido&quot;
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="active" defaultChecked={current.active} /> À venda
                    </label>
                  </div>
                </div>
              }
              recursos={
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {FEATURE_GROUPS.map((g) => (
                    <fieldset key={g} className="rounded-2xl border border-stone-200 p-4 text-sm dark:border-stone-800">
                      <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-stone-500">{g}</legend>
                      {FEATURES.filter((f) => f.group === g).map((f) => (
                        <label key={f.key} className="flex items-start gap-2.5 py-1.5">
                          <input
                            type="checkbox"
                            name="features"
                            value={f.key}
                            defaultChecked={current.features.includes(f.key)}
                            className="mt-1 h-4 w-4"
                          />
                          <span>
                            <span className="font-medium">{f.label}</span>
                            {f.soon && (
                              <span className="ml-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                                em construção
                              </span>
                            )}
                            <span className="block text-xs text-stone-500">{f.desc}</span>
                            {f.example && (
                              <span className="block text-xs text-stone-400">Exemplo: {f.example}</span>
                            )}
                          </span>
                        </label>
                      ))}
                    </fieldset>
                  ))}
                </div>
              }
            />
            <Button className="self-end">Salvar {current.name}</Button>
          </form>
        </Card>
      )}
    </main>
  );
}
