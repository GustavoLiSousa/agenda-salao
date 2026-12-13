import { lockedFeature } from "@/components/plan-lock";
import Link from "next/link";
import { Badge, Button, Card, Field, Notice, Stat } from "@/components/ui";
import { formatPrice } from "@/lib/format";
import { requirePermission } from "@/lib/session";
import { LEVEL, MOVEMENT_KINDS, stockLevel, type Movement, type Product } from "@/lib/stock";
import { todayIn, zonedToDate } from "@/lib/time";
import { moveStock, saveProduct } from "./actions";

export const metadata = { title: "Estoque | Agenda Inteligente" };

const OK: Record<string, string> = {
  venda: "Venda registrada.",
  entrada: "Entrada registrada.",
  apagado: "Produto apagado.",
};
const FILTERS = [
  { key: "", label: "Todos" },
  { key: "acabando", label: "Acabando" },
  { key: "venda", label: "À venda" },
  { key: "uso", label: "Uso interno" },
  { key: "inativos", label: "Inativos" },
] as const;

export default async function EstoquePage({
  searchParams,
}: {
  searchParams: Promise<{ f?: string; q?: string; ok?: string; erro?: string }>;
}) {
  const { f = "", q = "", ok, erro } = await searchParams;
  const { supabase, membership } = await requirePermission("estoque");
  const locked = await lockedFeature(membership.salon.id, "estoque", "Estoque");
  if (locked) return locked;
  const salon = membership.salon;
  const monthStart = zonedToDate(`${todayIn(salon.timezone).slice(0, 7)}-01`, "00:00", salon.timezone).toISOString();

  const [{ data: products, error: loadError }, { data: monthSales }, { data: recent }] = await Promise.all([
    supabase.from("products").select("*").eq("salon_id", salon.id).order("name").returns<Product[]>(),
    supabase
      .from("stock_movements")
      .select("quantity, unit_price_cents, unit_cost_cents, product_id")
      .eq("salon_id", salon.id)
      .eq("kind", "venda")
      .gte("created_at", monthStart)
      .returns<{ quantity: number; unit_price_cents: number | null; product_id: string }[]>(),
    supabase
      .from("stock_movements")
      .select("id, product_id, product_name, kind, quantity, unit_price_cents, created_at, professional:professionals(name)")
      .eq("salon_id", salon.id)
      .order("created_at", { ascending: false })
      .limit(12)
      .returns<Movement[]>(),
  ]);

  if (loadError)
    return (
      <main className="flex flex-col gap-4">
        <h1 className="font-display text-3xl font-semibold">Estoque</h1>
        <Notice kind="error">
          O estoque ainda não foi ativado no banco. Rode o arquivo comissoes_e_estoque.sql no Supabase e recarregue.
        </Notice>
      </main>
    );

  const all = products ?? [];
  const active = all.filter((p) => p.active);
  const low = active.filter((p) => p.quantity <= p.min_quantity);
  const costValue = active.reduce((t, p) => t + Math.max(0, p.quantity) * p.cost_cents, 0);
  const saleValue = active.filter((p) => p.for_sale).reduce((t, p) => t + Math.max(0, p.quantity) * p.price_cents, 0);
  const costOf = new Map(all.map((p) => [p.id, p.cost_cents]));
  const salesCents = (monthSales ?? []).reduce((t, s) => t + Math.abs(s.quantity) * (s.unit_price_cents ?? 0), 0);
  const salesProfit = (monthSales ?? []).reduce(
    (t, s) => t + Math.abs(s.quantity) * ((s.unit_price_cents ?? 0) - (costOf.get(s.product_id) ?? 0)),
    0,
  );

  const term = q.trim().toLowerCase();
  const list = all.filter((p) => {
    if (term && !`${p.name} ${p.brand ?? ""} ${p.category ?? ""} ${p.sku ?? ""}`.toLowerCase().includes(term)) return false;
    if (f === "acabando") return p.active && p.quantity <= p.min_quantity;
    if (f === "venda") return p.active && p.for_sale;
    if (f === "uso") return p.active && !p.for_sale;
    if (f === "inativos") return !p.active;
    return p.active;
  });

  return (
    <main className="flex flex-col gap-5">
      <div>
        <h1 className="font-display text-3xl font-semibold">Estoque</h1>
        <p className="text-sm text-stone-500">Produtos que você vende e usa no salão.</p>
      </div>
      {erro && <Notice kind="error">{erro}</Notice>}
      {ok && OK[ok] && <Notice kind="success">{OK[ok]}</Notice>}

      {low.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <p className="font-semibold">⚠️ {low.length} produto(s) acabando. Hora de repor:</p>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {low.map((p) => (
              <li key={p.id}>
                <Link href={`/painel/estoque/${p.id}`} className="underline">
                  {p.name}
                </Link>{" "}
                ({p.quantity} de mínimo {p.min_quantity})
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Produtos ativos" value={active.length} hint={low.length ? `${low.length} acabando` : "Tudo em dia"} />
        <Stat label="Vendas no mês" value={formatPrice(salesCents)} hint={`Lucro bruto ${formatPrice(salesProfit)}`} />
        <Stat label="Estoque a preço de custo" value={formatPrice(costValue)} />
        <Stat label="Estoque a preço de venda" value={formatPrice(saleValue)} />
      </div>

      <Card className="p-0">
        <div className="flex flex-col gap-3 px-4 pt-4 sm:px-5">
          <form className="flex gap-2" action="/painel/estoque">
            {f && <input type="hidden" name="f" value={f} />}
            <input
              name="q"
              defaultValue={q}
              placeholder="Buscar produto, marca, código..."
              className="w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
            />
          </form>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {FILTERS.map((x) => (
              <Link
                key={x.key}
                href={`/painel/estoque${x.key ? `?f=${x.key}` : ""}`}
                className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${
                  f === x.key
                    ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
                    : "border border-stone-300 text-stone-700 dark:border-stone-700 dark:text-stone-300"
                }`}
              >
                {x.label}
                {x.key === "acabando" && low.length ? ` (${low.length})` : ""}
              </Link>
            ))}
          </div>
        </div>
        {list.length ? (
          <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
            {list.map((p) => {
              const lvl = LEVEL[stockLevel(p)];
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                  <Link href={`/painel/estoque/${p.id}`} className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block truncate text-xs text-stone-500">
                      {[p.brand, p.category, p.for_sale ? formatPrice(p.price_cents) : "uso interno"]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </Link>
                  <span className="text-right">
                    <span className="block font-display text-xl font-semibold tabular-nums">{p.quantity}</span>
                    <Badge className={lvl.cls}>{lvl.label}</Badge>
                  </span>
                  {p.active && p.for_sale && p.quantity > 0 && (
                    <form action={moveStock} className="flex items-center gap-1">
                      <input type="hidden" name="product_id" value={p.id} />
                      <input type="hidden" name="kind" value="venda" />
                      <input type="hidden" name="quantity" value="1" />
                      <input type="hidden" name="from" value="lista" />
                      <button
                        className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        title="Registrar a venda de 1 unidade"
                      >
                        Vender 1
                      </button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-6 text-sm text-stone-500">
            {all.length ? "Nenhum produto neste filtro." : "Nenhum produto ainda. Cadastre o primeiro abaixo."}
          </p>
        )}
      </Card>

      <Card id="novo">
        <form action={saveProduct} className="flex flex-col gap-4">
          <h2 className="font-display text-lg font-semibold">Novo produto</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome" name="name" required placeholder="Esmalte vermelho 9 ml" />
            <Field label="Marca (opcional)" name="brand" />
            <Field label="Categoria (opcional)" name="category" placeholder="Cabelo, unhas, pele..." />
            <Field label="Código de barras / SKU (opcional)" name="sku" />
            <Field label="Preço de venda (R$)" name="price" inputMode="decimal" placeholder="45,00" />
            <Field label="Custo (R$)" name="cost" inputMode="decimal" placeholder="22,00" hint="Quanto você paga. Mostra o lucro." />
            <Field label="Quantidade que tem agora" name="quantity" type="number" min={0} defaultValue={0} />
            <Field
              label="Avisar quando chegar em"
              name="min_quantity"
              type="number"
              min={0}
              defaultValue={2}
              hint="Estoque mínimo. Abaixo disso aparece o alerta."
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="for_sale" defaultChecked /> Vendo este produto para clientes (desmarque se for só
            uso interno)
          </label>
          <Button className="self-start">Cadastrar produto</Button>
        </form>
      </Card>

      {recent && recent.length > 0 && (
        <Card>
          <h2 className="font-display text-lg font-semibold">Últimas movimentações</h2>
          <ul className="mt-2 divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {recent.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className={`font-semibold ${MOVEMENT_KINDS[m.kind].cls}`}>{MOVEMENT_KINDS[m.kind].label}</span>{" "}
                  <Link href={`/painel/estoque/${m.product_id}`} className="underline-offset-2 hover:underline">
                    {m.product_name}
                  </Link>
                  {m.professional?.name ? <span className="text-stone-500"> · {m.professional.name}</span> : null}
                </span>
                <span className="shrink-0 tabular-nums">
                  {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                  <span className="ml-2 text-xs text-stone-500">
                    {new Intl.DateTimeFormat("pt-BR", {
                      day: "2-digit",
                      month: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: salon.timezone,
                    }).format(new Date(m.created_at))}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </main>
  );
}
