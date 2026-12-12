import { lockedFeature } from "@/components/plan-lock";
import { notFound } from "next/navigation";
import { Badge, Button, Card, Field, GhostButton, Notice, PageHeader, Select } from "@/components/ui";
import { formatPrice } from "@/lib/format";
import { centsToInput } from "@/lib/parse";
import { requirePermission } from "@/lib/session";
import { LEVEL, MOVEMENT_KINDS, stockLevel, type Movement, type Product } from "@/lib/stock";
import { deleteProduct, moveStock, saveProduct, undoMovement } from "../actions";

export const metadata = { title: "Produto | Agenda Inteligente" };

const OK: Record<string, string> = {
  criado: "Produto cadastrado!",
  salvo: "Produto salvo.",
  venda: "Venda registrada.",
  entrada: "Entrada registrada.",
  uso: "Uso registrado.",
  perda: "Perda registrada.",
  ajuste: "Contagem registrada. O saldo foi corrigido.",
  igual: "A contagem bate com o sistema. Nada mudou.",
  desfeito: "Movimentação desfeita.",
};

export default async function ProdutoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; erro?: string }>;
}) {
  const { id } = await params;
  const { ok, erro } = await searchParams;
  const { supabase, membership } = await requirePermission("estoque");
  const locked = await lockedFeature(membership.salon.id, "estoque", "Estoque");
  if (locked) return locked;
  const salon = membership.salon;
  const owner = membership.role === "owner";

  const [{ data: p }, { data: moves }, { data: pros }] = await Promise.all([
    supabase.from("products").select("*").eq("id", id).eq("salon_id", salon.id).maybeSingle<Product>(),
    supabase
      .from("stock_movements")
      .select(
        "id, product_id, product_name, kind, quantity, unit_price_cents, unit_cost_cents, professional_id, note, balance_after, created_at, professional:professionals(name)",
      )
      .eq("product_id", id)
      .order("created_at", { ascending: false })
      .limit(100)
      .returns<Movement[]>(),
    supabase
      .from("professionals")
      .select("id, name")
      .eq("salon_id", salon.id)
      .eq("active", true)
      .order("name")
      .returns<{ id: string; name: string }[]>(),
  ]);
  if (!p) notFound();
  const lvl = LEVEL[stockLevel(p)];
  const when = (iso: string) =>
    new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: salon.timezone,
    }).format(new Date(iso));

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <PageHeader
        back={{ href: "/painel/estoque", label: "Estoque" }}
        title={p.name}
        subtitle={[p.brand, p.category, p.sku].filter(Boolean).join(" · ") || undefined}
      />
      {erro && <Notice kind="error">{erro}</Notice>}
      {ok && OK[ok] && <Notice kind="success">{OK[ok]}</Notice>}

      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-stone-500">Em estoque</p>
          <p className="font-display text-4xl font-semibold tabular-nums">{p.quantity}</p>
          <Badge className={lvl.cls}>{lvl.label}</Badge>
        </div>
        <div className="text-right text-sm">
          <p>Mínimo: <b>{p.min_quantity}</b></p>
          {p.for_sale && <p>Venda: <b>{formatPrice(p.price_cents)}</b></p>}
          <p>Custo: <b>{formatPrice(p.cost_cents)}</b></p>
          {p.for_sale && p.price_cents > 0 && (
            <p className="text-xs text-stone-500">
              Lucro por unidade: {formatPrice(p.price_cents - p.cost_cents)} (
              {Math.round(((p.price_cents - p.cost_cents) / p.price_cents) * 100)}%)
            </p>
          )}
        </div>
      </Card>

      <Card>
        <form action={moveStock} className="flex flex-col gap-4">
          <input type="hidden" name="product_id" value={p.id} />
          <h2 className="font-display text-lg font-semibold">Movimentar</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="O que aconteceu" name="kind" defaultValue={p.for_sale ? "venda" : "uso"}>
              {Object.entries(MOVEMENT_KINDS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}: {v.hint}
                </option>
              ))}
            </Select>
            <Field
              label="Quantidade"
              name="quantity"
              type="number"
              min={0}
              defaultValue={1}
              required
              hint="Em Contagem, informe quantos tem na prateleira agora."
            />
            <Field
              label="Valor unitário (R$)"
              name="unit_price"
              inputMode="decimal"
              placeholder={centsToInput(p.for_sale ? p.price_cents : p.cost_cents)}
              hint="Venda: preço cobrado (vazio = preço do cadastro). Entrada: custo pago."
            />
            <Select label="Quem vendeu (comissão)" name="professional_id" defaultValue={membership.professional_id ?? ""}>
              <option value="">Ninguém / balcão</option>
              {(pros ?? []).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
            <div className="sm:col-span-2">
              <Field label="Observação (opcional)" name="note" placeholder="Nota fiscal 123, cliente Maria..." />
            </div>
          </div>
          <Button className="self-start">Registrar</Button>
        </form>
      </Card>

      <Card className="p-0">
        <h2 className="px-4 pt-4 font-display text-lg font-semibold sm:px-5">Histórico</h2>
        {moves?.length ? (
          <ul className="mt-2 divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {moves.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-5">
                <span className="min-w-0">
                  <span className={`font-semibold ${MOVEMENT_KINDS[m.kind].cls}`}>{MOVEMENT_KINDS[m.kind].label}</span>{" "}
                  <span className="tabular-nums">{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</span>
                  {m.kind === "venda" && m.unit_price_cents != null && (
                    <span className="text-stone-500"> · {formatPrice(Math.abs(m.quantity) * m.unit_price_cents)}</span>
                  )}
                  {m.kind === "entrada" && m.unit_cost_cents != null && (
                    <span className="text-stone-500"> · custo {formatPrice(m.unit_cost_cents)}/un</span>
                  )}
                  {m.professional?.name && <span className="text-stone-500"> · {m.professional.name}</span>}
                  <span className="block text-xs text-stone-500">
                    {when(m.created_at)}
                    {m.balance_after != null ? ` · saldo ${m.balance_after}` : ""}
                    {m.note ? ` · ${m.note}` : ""}
                  </span>
                </span>
                {owner && (
                  <form action={undoMovement}>
                    <input type="hidden" name="product_id" value={p.id} />
                    <input type="hidden" name="movement_id" value={m.id} />
                    <GhostButton className="text-xs">Desfazer</GhostButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-stone-500">Nenhuma movimentação ainda.</p>
        )}
      </Card>

      <Card>
        <form action={saveProduct} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={p.id} />
          <h2 className="font-display text-lg font-semibold">Dados do produto</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome" name="name" defaultValue={p.name} required />
            <Field label="Marca" name="brand" defaultValue={p.brand ?? ""} />
            <Field label="Categoria" name="category" defaultValue={p.category ?? ""} />
            <Field label="Código de barras / SKU" name="sku" defaultValue={p.sku ?? ""} />
            <Field label="Preço de venda (R$)" name="price" inputMode="decimal" defaultValue={centsToInput(p.price_cents)} />
            <Field label="Custo (R$)" name="cost" inputMode="decimal" defaultValue={centsToInput(p.cost_cents)} />
            <Field
              label="Avisar quando chegar em"
              name="min_quantity"
              type="number"
              min={0}
              defaultValue={p.min_quantity}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="for_sale" defaultChecked={p.for_sale} /> Vendo para clientes
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="active" defaultChecked={p.active} /> Ativo (desmarque para esconder sem perder o
            histórico)
          </label>
          <p className="text-xs text-stone-500">A quantidade muda só pelas movimentações acima, para tudo ficar registrado.</p>
          <Button className="self-start">Salvar</Button>
        </form>
      </Card>

      {owner && (
        <Card className="flex flex-col gap-2 border-red-200 dark:border-red-900">
          <h2 className="font-semibold text-red-700 dark:text-red-400">Apagar produto</h2>
          <p className="text-xs text-stone-500">
            Apaga também o histórico e as vendas dele (inclusive da comissão). Prefira desmarcar &quot;Ativo&quot;.
          </p>
          <form action={deleteProduct}>
            <input type="hidden" name="id" value={p.id} />
            <GhostButton className="border-red-300 text-red-600 dark:border-red-900">Apagar {p.name}</GhostButton>
          </form>
        </Card>
      )}
    </main>
  );
}
