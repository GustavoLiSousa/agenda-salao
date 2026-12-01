// Orientações de preparo e contraindicações dos serviços ("Vá sem maquiagem",
// "Não lave o cabelo 24h antes", "Teste de mecha antes"...).

export type PrepItem = { name: string; prep_notes?: string | null; prep_confirm?: boolean | null };

export function hasPrep(items: PrepItem[]) {
  return items.some((i) => i.prep_notes && i.prep_notes.trim());
}

export function PrepNotes({
  items,
  title = "Antes de vir",
  confirmName,
}: {
  items: PrepItem[];
  title?: string;
  /** Nome do campo do "Li e estou de acordo" (só aparece se algum serviço pedir). */
  confirmName?: string;
}) {
  const list = items.filter((i) => i.prep_notes && i.prep_notes.trim());
  if (!list.length) return null;
  const needsConfirm = !!confirmName && list.some((i) => i.prep_confirm);
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
      <p className="font-semibold">⚠️ {title}</p>
      {list.map((i) => (
        <div key={i.name}>
          {list.length > 1 && <p className="font-medium">{i.name}</p>}
          <ul className="list-disc pl-5">
            {i
              .prep_notes!.split(/\n+/)
              .map((l) => l.trim())
              .filter(Boolean)
              .map((l, n) => (
                <li key={n}>{l}</li>
              ))}
          </ul>
        </div>
      ))}
      {needsConfirm && (
        <label className="mt-1 flex items-start gap-2 font-medium">
          <input type="checkbox" name={confirmName} required className="mt-0.5 h-4 w-4 accent-stone-900" />
          Li as orientações e estou de acordo
        </label>
      )}
    </div>
  );
}
