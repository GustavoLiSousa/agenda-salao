/** Quantos dias a divulgação mostra: 1, 3, 7 ou 15. */
export const DAY_OPTIONS = [1, 3, 7, 15] as const;
export function parseDays(v: string | null | undefined): number {
  const n = Number(v);
  return (DAY_OPTIONS as readonly number[]).includes(n) ? n : 1;
}
