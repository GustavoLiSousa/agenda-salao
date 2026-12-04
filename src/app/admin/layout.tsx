import Link from "next/link";
import { signOut } from "@/app/entrar/actions";
import { BrandMark } from "@/components/brand-mark";
import { requireAdmin } from "@/lib/session";
import { supportCounts } from "@/lib/support";
import { AdminNav } from "./nav";

export const dynamic = "force-dynamic";
export const metadata = { title: "Administração | Agenda Inteligente" };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { supabase, membership } = await requireAdmin();
  const { pendingAdmin } = await supportCounts(supabase);
  return (
    <div className="min-h-screen pb-16">
      <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-[var(--background)]/90 backdrop-blur dark:border-stone-800">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/admin" className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-stone-950 ring-1 ring-brand-300/30">
              <BrandMark className="h-8 w-8" />
            </span>
            <span className="min-w-0">
              <span className="block font-display text-lg font-semibold leading-tight">Agenda Inteligente</span>
              <span className="block text-[10px] font-semibold uppercase tracking-[0.2em] text-fuchsia-700 dark:text-fuchsia-300">
                Administração
              </span>
            </span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            {membership && (
              <Link href="/painel" className="text-stone-600 hover:text-stone-900 dark:text-stone-300 dark:hover:text-stone-100">
                Meu salão ›
              </Link>
            )}
            <form action={signOut}>
              <button className="text-stone-500 hover:text-stone-900 dark:hover:text-stone-100">Sair</button>
            </form>
          </div>
        </div>
        <AdminNav badge={pendingAdmin} />
      </header>
      <div className="mx-auto max-w-5xl px-4 py-5">{children}</div>
    </div>
  );
}
