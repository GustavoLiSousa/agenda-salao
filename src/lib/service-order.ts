// Ordem dos serviços igual à que o cliente vê no link do salão:
// ordem definida em Serviços (sort_order), depois nome, agrupados por categoria
// na ordem em que a categoria aparece primeiro.
// A consulta deve vir com .order("sort_order").order("name").

type WithCategory = { category?: string | null };

export function serviceGroups<T extends WithCategory>(list: T[]): { label: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const s of list) {
    const k = s.category?.trim() || "Serviços";
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  return [...groups.entries()].map(([label, items]) => ({ label, items }));
}

/** Mesma lista, reordenada pela vitrine (útil para o primeiro item ser o pré-selecionado). */
export function orderLikeClient<T extends WithCategory>(list: T[]): T[] {
  return serviceGroups(list).flatMap((g) => g.items);
}
