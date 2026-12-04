import { Fragment } from "react";
import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { formatPrice, whatsappLink } from "@/lib/format";
import { FeatureHint } from "@/components/feature-hint";
import { FEATURES, FEATURE_GROUPS, yearlyFreeMonths, type Plan } from "@/lib/plans";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Planos | Agenda Inteligente",
  description: "Agenda online, app com a cara do seu salão, comissões, estoque e fim das faltas. Escolha o seu plano.",
};
export const viewport = { themeColor: "#0b0618" };

export default async function PlanosPage({ searchParams }: { searchParams: Promise<{ ciclo?: string }> }) {
  const { ciclo } = await searchParams;
  const yearly = ciclo === "anual";
  const plans: Plan[] = [];
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data } = await supabase.from("plans").select("*").eq("active", true).order("sort_order").returns<Plan[]>();
    plans.push(...(data ?? []));
  }
  const sales = process.env.NEXT_PUBLIC_SALES_WHATSAPP;
  const contact = (p: Plan) =>
    sales
      ? whatsappLink(sales, `Olá! Tenho interesse no plano ${p.name} da Agenda Inteligente${yearly ? " (anual)" : ""}.`)
      : "/entrar?aba=gestao";
  const maxFree = Math.max(0, ...plans.map(yearlyFreeMonths));

  return (
    <main className="relative isolate min-h-screen overflow-hidden bg-[#0b0618] pb-20 text-stone-100">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="aurora-a absolute -left-1/4 -top-1/4 h-[60vh] w-[90vw] rounded-full bg-[radial-gradient(closest-side,rgba(192,38,211,0.45),transparent)] blur-3xl" />
        <div className="aurora-b absolute -right-1/4 top-1/3 h-[50vh] w-[70vw] rounded-full bg-[radial-gradient(closest-side,rgba(251,146,60,0.3),transparent)] blur-3xl" />
      </div>

      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Link href="/" className="flex items-center gap-2">
          <BrandMark className="h-9 w-9" tone="vivid" />
          <span className="font-display text-lg font-semibold">Agenda Inteligente</span>
        </Link>
        <Link href="/entrar?aba=gestao" className="text-sm text-violet-100/80 hover:text-white">
          Já sou cliente ›
        </Link>
      </header>

      <section className="mx-auto max-w-3xl px-5 pt-6 text-center">
        <h1 className="text-shine font-display text-4xl font-semibold tracking-tight sm:text-5xl">
          Agenda cheia, cadeira sem falta
        </h1>
        <p className="mt-4 text-base leading-relaxed text-violet-100/75">
          Seu cliente marca sozinho pelo app com a cara do seu salão. Você acompanha equipe, comissões e caixa de qualquer
          lugar. Todos os planos começam com <strong className="text-white">30 dias de teste com tudo liberado</strong>.
        </p>
        <div className="mt-6 inline-flex rounded-full bg-white/10 p-1 text-sm">
          <Link
            href="/planos"
            className={`rounded-full px-4 py-1.5 ${!yearly ? "bg-white font-semibold text-stone-900" : "text-violet-100"}`}
          >
            Mensal
          </Link>
          <Link
            href="/planos?ciclo=anual"
            className={`rounded-full px-4 py-1.5 ${yearly ? "bg-white font-semibold text-stone-900" : "text-violet-100"}`}
          >
            Anual{maxFree > 0 && <span className="ml-1 text-emerald-500">{maxFree} meses grátis</span>}
          </Link>
        </div>
      </section>

      <section className="mx-auto mt-10 grid max-w-6xl gap-5 px-5 md:grid-cols-3">
        {plans.map((p, i) => {
          const prev = plans[i - 1];
          const monthly = yearly && p.price_year_cents ? Math.round(p.price_year_cents / 12) : p.price_month_cents;
          const free = yearlyFreeMonths(p);
          const own = FEATURES.filter((f) => p.features.includes(f.key) && !prev?.features.includes(f.key));
          return (
            <article
              key={p.key}
              className={`relative flex flex-col rounded-3xl border p-6 backdrop-blur ${
                p.highlight
                  ? "border-fuchsia-400/70 bg-white/[0.09] shadow-[0_20px_80px_-20px_rgba(217,70,239,0.6)]"
                  : "border-white/10 bg-white/[0.04]"
              }`}
            >
              {p.highlight && (
                <span className="absolute -top-3 left-6 rounded-full bg-gradient-to-r from-fuchsia-500 to-orange-400 px-3 py-1 text-xs font-semibold text-white">
                  Mais escolhido
                </span>
              )}
              <h2 className="font-display text-2xl font-semibold">{p.name}</h2>
              {p.tagline && <p className="mt-1 min-h-[3rem] text-sm text-violet-100/70">{p.tagline}</p>}
              <p className="mt-4">
                <span className="font-display text-4xl font-semibold">{formatPrice(monthly)}</span>
                <span className="text-sm text-violet-100/60">/mês</span>
              </p>
              <p className="text-xs text-violet-100/60">
                {yearly && p.price_year_cents
                  ? `${formatPrice(p.price_year_cents)} por ano${free > 0 ? ` · ${free} meses grátis` : ""}`
                  : "sem fidelidade"}
              </p>
              <p className="mt-2 text-sm text-violet-100/80">
                {p.max_professionals ? `Até ${p.max_professionals} profissionais` : "Profissionais ilimitados"}
              </p>

              <ul className="mt-5 flex-1 space-y-2 text-sm">
                {prev && <li className="font-medium text-white">Tudo do {prev.name}, mais:</li>}
                {own.map((f) => (
                  <li key={f.key} className="flex gap-2">
                    <span className="text-emerald-400">✓</span>
                    <span className="min-w-0">
                      {f.label}
                      {f.soon && (
                        <span className="ml-1 rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-violet-100/70">
                          em construção
                        </span>
                      )}
                      <FeatureHint desc={f.desc} example={f.example} tone="dark" />
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-5 rounded-2xl bg-white/5 p-3 text-xs text-violet-100/75">
                <p className="font-semibold text-white">
                  Implantação: {p.setup_fee_cents ? formatPrice(p.setup_fee_cents) : "grátis"}
                  {p.setup_fee_cents > 0 && <span className="font-normal text-violet-100/60"> (uma vez)</span>}
                </p>
                {p.setup_includes && <p className="mt-1">{p.setup_includes}</p>}
              </div>

              <a
                href={contact(p)}
                target={sales ? "_blank" : undefined}
                rel="noreferrer"
                className={`mt-5 rounded-2xl py-3 text-center font-semibold transition ${
                  p.highlight
                    ? "bg-gradient-to-r from-fuchsia-500 to-orange-400 text-white hover:brightness-110"
                    : "bg-white text-stone-900 hover:bg-violet-50"
                }`}
              >
                Quero o {p.name}
              </a>
            </article>
          );
        })}
        {plans.length === 0 && <p className="text-center text-violet-100/70 md:col-span-3">Planos em breve.</p>}
      </section>

      {plans.length > 0 && (
        <section className="mx-auto mt-14 max-w-6xl px-5">
          <h2 className="mb-4 text-center font-display text-2xl font-semibold">Compare tudo</h2>
          <div className="overflow-x-auto rounded-2xl border border-white/10">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="bg-white/5 text-left">
                  <th className="px-4 py-3 font-medium">Recurso</th>
                  {plans.map((p) => (
                    <th key={p.key} className="px-4 py-3 text-center font-semibold">
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {FEATURE_GROUPS.map((g) => (
                  <Fragment key={g}>
                    <tr>
                      <td colSpan={plans.length + 1} className="px-4 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-fuchsia-200/80">
                        {g}
                      </td>
                    </tr>
                    {FEATURES.filter((f) => f.group === g).map((f) => (
                      <tr key={f.key} className="border-t border-white/5">
                        <td className="px-4 py-2">
                          <span className="text-white">{f.label}</span>
                          <span className="block text-xs text-violet-100/55">{f.desc}</span>
                          {f.example && <FeatureHint desc="" example={f.example} tone="dark" />}
                        </td>
                        {plans.map((p) => (
                          <td key={p.key} className="px-4 py-2 text-center">
                            {p.features.includes(f.key) ? <span className="text-emerald-400">✓</span> : <span className="text-white/20">—</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-center text-xs text-violet-100/55">
            Itens &quot;em breve&quot; entram no seu plano sem custo extra assim que forem lançados. O atendente de IA no
            WhatsApp tem um custo de mensagens da Meta, cobrado à parte conforme o uso.
          </p>
        </section>
      )}
    </main>
  );
}
