"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin", label: "Resumo" },
  { href: "/admin/saloes", label: "Salões e licenças" },
  { href: "/admin/planos", label: "Planos" },
  { href: "/admin/usuarios", label: "Usuários" },
  { href: "/admin/suporte", label: "Suporte" },
  { href: "/admin/falhas", label: "Falhas" },
  { href: "/admin/relatorio", label: "Relatório" },
  { href: "/admin/convites", label: "Convites" },
];

/** badge: chamados esperando resposta do suporte. */
export function AdminNav({ badge = 0 }: { badge?: number }) {
  const path = usePathname();
  const on = (href: string) => (href === "/admin" ? path === "/admin" : path.startsWith(href));
  return (
    <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-3">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={`shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium transition ${
            on(t.href)
              ? "border-fuchsia-600 text-stone-900 dark:text-stone-50"
              : "border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-200"
          }`}
        >
          {t.label}
          {t.href === "/admin/suporte" && badge > 0 && (
            <span className="ml-1.5 rounded-full bg-fuchsia-600 px-1.5 text-xs font-semibold text-white">{badge}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}
