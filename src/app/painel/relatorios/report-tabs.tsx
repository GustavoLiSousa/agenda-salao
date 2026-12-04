import Link from "next/link";

/** Abas da tela única de Relatórios: o resumo (salão ou só os seus atendimentos) e os seus ganhos. */
export function ReportTabs({ on, resumoLabel }: { on: "resumo" | "ganhos"; resumoLabel: string }) {
  const tab = (active: boolean) =>
    `rounded-full px-4 py-1.5 text-sm font-semibold transition ${
      active
        ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
        : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
    }`;
  return (
    <nav className="flex w-fit gap-1 rounded-full border border-stone-200 bg-white p-1 print:hidden dark:border-stone-800 dark:bg-stone-900">
      <Link href="/painel/relatorios" className={tab(on === "resumo")}>
        {resumoLabel}
      </Link>
      <Link href="/painel/relatorios/ganhos" className={tab(on === "ganhos")}>
        Meus ganhos
      </Link>
    </nav>
  );
}
