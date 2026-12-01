import Link from "next/link";
import type { Membership } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

/** Aviso no Início quando algum produto do estoque chegou no mínimo. */
export async function LowStockNotice({ membership }: { membership: Membership }) {
  if (!can(membership, "estoque")) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("products")
    .select("name, quantity")
    .eq("salon_id", membership.salon.id)
    .eq("low", true)
    .order("quantity")
    .limit(6)
    .returns<{ name: string; quantity: number }[]>();
  if (!data?.length) return null;
  return (
    <Link
      href="/painel/estoque?f=acabando"
      className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
    >
      <span className="text-xl" aria-hidden>
        📦
      </span>
      <span className="min-w-0 flex-1">
        <b>Estoque acabando:</b> {data.map((p) => `${p.name} (${p.quantity})`).join(", ")}
      </span>
      <span className="shrink-0 font-semibold">Repor ›</span>
    </Link>
  );
}
