import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { isPlatformAdmin } from "@/lib/session";
import { requireSupportUser } from "./session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Suporte e ideias | Agenda Inteligente", robots: { index: false } };

export default async function SuporteLayout({ children }: { children: React.ReactNode }) {
  const { membership } = await requireSupportUser();
  const admin = await isPlatformAdmin();
  // volta para a área de cada um: painel do salão, administração ou central do cliente
  const back = membership
    ? { href: "/painel", label: "Voltar ao painel" }
    : admin
      ? { href: "/admin", label: "Voltar à administração" }
      : { href: "/minha-conta", label: "Voltar à minha conta" };
  return (
    <div className="min-h-screen pb-16">
      <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-[var(--background)]/90 backdrop-blur dark:border-stone-800">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/suporte" className="flex min-w-0 items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-stone-950 ring-1 ring-brand-300/30">
              <BrandMark className="h-8 w-8" />
            </span>
            <span className="min-w-0">
              <span className="block font-display text-lg font-semibold leading-tight">Agenda Inteligente</span>
              <span className="block text-[10px] font-semibold uppercase tracking-[0.2em] text-stone-500">Suporte e ideias</span>
            </span>
          </Link>
          <Link href={back.href} className="shrink-0 text-sm text-stone-600 hover:text-stone-900 dark:text-stone-300 dark:hover:text-stone-100">
            {back.label} ›
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-3xl px-4 py-5">{children}</div>
    </div>
  );
}
