/**
 * "Ver exemplo" ao lado de um recurso do plano: abre ali mesmo o que o recurso
 * faz e um exemplo do dia a dia. Sem JavaScript (usa <details>).
 */
export function FeatureHint({
  desc,
  example,
  tone = "light",
}: {
  desc: string;
  example?: string;
  tone?: "light" | "dark";
}) {
  const dark = tone === "dark";
  return (
    <details className="group mt-0.5">
      <summary
        className={`inline-flex cursor-pointer list-none items-center gap-1 text-xs font-medium [&::-webkit-details-marker]:hidden ${
          dark ? "text-fuchsia-200/80 hover:text-white" : "text-brand-700 hover:underline dark:text-brand-300"
        }`}
      >
        <span aria-hidden className="transition group-open:rotate-90">›</span>
        <span className="group-open:hidden">Ver exemplo</span>
        <span className="hidden group-open:inline">Fechar exemplo</span>
      </summary>
      <div
        className={`mt-1.5 rounded-xl px-3 py-2 text-xs leading-relaxed ${
          dark ? "bg-white/[0.07] text-violet-50/90" : "bg-stone-50 text-stone-700 dark:bg-stone-800/70 dark:text-stone-300"
        }`}
      >
        {desc && <p>{desc}</p>}
        {example && (
          <p className="mt-1">
            <b>Exemplo:</b> {example}
          </p>
        )}
      </div>
    </details>
  );
}
