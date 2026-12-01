/** Estoque: tipos e textos compartilhados. */

export type Product = {
  id: string;
  salon_id: string;
  name: string;
  brand: string | null;
  category: string | null;
  sku: string | null;
  cost_cents: number;
  price_cents: number;
  quantity: number;
  min_quantity: number;
  for_sale: boolean;
  active: boolean;
  low: boolean;
  updated_at: string;
};

export type Movement = {
  id: string;
  product_id: string;
  product_name: string;
  kind: MovementKind;
  quantity: number;
  unit_price_cents: number | null;
  unit_cost_cents: number | null;
  professional_id: string | null;
  note: string | null;
  balance_after: number | null;
  created_at: string;
  professional?: { name: string } | null;
};

export const MOVEMENT_KINDS = {
  venda: { label: "Venda", hint: "Vendeu ao cliente (sai do estoque)", sign: -1, cls: "text-emerald-700 dark:text-emerald-400" },
  entrada: { label: "Entrada", hint: "Comprou / chegou mercadoria", sign: 1, cls: "text-sky-700 dark:text-sky-400" },
  uso: { label: "Uso no salão", hint: "Usado nos atendimentos", sign: -1, cls: "text-stone-600 dark:text-stone-300" },
  perda: { label: "Perda", hint: "Venceu, quebrou, sumiu", sign: -1, cls: "text-rose-700 dark:text-rose-400" },
  ajuste: { label: "Contagem", hint: "Corrige para a quantidade real contada", sign: 0, cls: "text-amber-700 dark:text-amber-400" },
} as const;

export type MovementKind = keyof typeof MOVEMENT_KINDS;

export const stockLevel = (p: Pick<Product, "quantity" | "min_quantity" | "active">) =>
  !p.active ? "off" : p.quantity <= 0 ? "out" : p.quantity <= p.min_quantity ? "low" : "ok";

export const LEVEL = {
  ok: { label: "Em estoque", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  low: { label: "Acabando", cls: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  out: { label: "Esgotado", cls: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200" },
  off: { label: "Inativo", cls: "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300" },
} as const;
