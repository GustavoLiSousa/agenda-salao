// Agendamento de vários serviços no mesmo dia (combo).
// Cruza os horários livres de cada profissional e monta sequências em que
// um serviço começa quando o anterior termina (com uma folga máxima).

export type ComboItem = { serviceId: string; professionalId: string; start: number; end: number };
export type ComboOption = { items: ComboItem[]; start: number; end: number; gapMin: number };

/** Horários livres (início em ms) e duração de cada par profissional+serviço. */
export type SlotTable = Map<string, { starts: number[]; durMin: number }>;
export const slotKey = (professionalId: string, serviceId: string) => `${professionalId}|${serviceId}`;

const MIN = 60_000;
/** Maior espera aceita entre um serviço e o próximo. */
export const MAX_GAP_MIN = 60;

function permutations<T>(list: T[]): T[][] {
  if (list.length <= 1) return [list];
  return list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((p) => [x, ...p]));
}

/** Primeiro início >= t em uma lista ordenada. */
function firstAtOrAfter(sorted: number[], t: number) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo < sorted.length ? sorted[lo] : null;
}

/**
 * Monta as opções de visita.
 * services: na ordem que o cliente escolheu (é a preferida; outras ordens entram se ajudarem).
 * prosFor: profissionais aceitos para cada serviço.
 * dayOf: dia (AAAA-MM-DD) de um instante, no fuso do salão.
 * endBy: se informado, função que devolve o limite de término (ms) de um dia.
 */
export function buildComboOptions({
  services,
  prosFor,
  table,
  dayOf,
  endBy,
  keepOrder = false,
  extra = [],
}: {
  services: string[];
  prosFor: (serviceId: string) => string[];
  table: SlotTable;
  dayOf: (ms: number) => string;
  endBy?: ((day: string) => number) | null;
  keepOrder?: boolean;
  /** Visitas já prontas (mesmo profissional, um serviço logo após o outro), na ordem escolhida. */
  extra?: ComboOption[];
}): Map<string, ComboOption[]> {
  const orders = keepOrder ? [services] : permutations(services);
  const found = new Map<string, ComboOption & { orderIdx: number }>();

  for (const o of extra) {
    const day = dayOf(o.start);
    if (dayOf(o.end - 1) !== day) continue;
    if (endBy && o.end > endBy(day)) continue;
    if (!found.has(`${o.start}`)) found.set(`${o.start}`, { ...o, gapMin: 0, orderIdx: 0 });
  }

  orders.forEach((order, orderIdx) => {
    const [first, ...rest] = order;
    for (const pro of prosFor(first)) {
      const firstSlots = table.get(slotKey(pro, first));
      if (!firstSlots) continue;
      for (const start of firstSlots.starts) {
        const items: ComboItem[] = [{ serviceId: first, professionalId: pro, start, end: start + firstSlots.durMin * MIN }];
        let gap = 0;
        let ok = true;
        for (const svc of rest) {
          const prevEnd = items[items.length - 1].end;
          let best: ComboItem | null = null;
          for (const p of prosFor(svc)) {
            const t = table.get(slotKey(p, svc));
            if (!t) continue;
            const s = firstAtOrAfter(t.starts, prevEnd);
            if (s === null || s - prevEnd > MAX_GAP_MIN * MIN) continue;
            // prefere quem começa antes; empate: o mesmo profissional do serviço anterior
            const sameAsPrev = p === items[items.length - 1].professionalId;
            if (!best || s < best.start || (s === best.start && sameAsPrev)) {
              best = { serviceId: svc, professionalId: p, start: s, end: s + t.durMin * MIN };
            }
          }
          if (!best) {
            ok = false;
            break;
          }
          gap += (best.start - prevEnd) / MIN;
          items.push(best);
        }
        if (!ok) continue;
        const end = items[items.length - 1].end;
        const day = dayOf(start);
        if (dayOf(end - 1) !== day) continue;
        if (endBy && end > endBy(day)) continue;

        // uma opção por horário de início: fica a de menos espera, depois a da ordem escolhida
        const key = `${start}`;
        const cur = found.get(key);
        const cand = { items, start, end, gapMin: gap, orderIdx };
        if (
          !cur ||
          cand.gapMin < cur.gapMin ||
          (cand.gapMin === cur.gapMin && (cand.orderIdx < cur.orderIdx || (cand.orderIdx === cur.orderIdx && cand.end < cur.end)))
        ) {
          found.set(key, cand);
        }
      }
    }
  });

  const byDay = new Map<string, ComboOption[]>();
  for (const o of [...found.values()].sort((a, b) => a.start - b.start)) {
    const d = dayOf(o.start);
    byDay.set(d, [...(byDay.get(d) ?? []), { items: o.items, start: o.start, end: o.end, gapMin: o.gapMin }]);
  }
  return byDay;
}
