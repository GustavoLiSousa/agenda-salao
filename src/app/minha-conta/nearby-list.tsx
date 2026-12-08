import Link from "next/link";
import { DistanceBadge, type SalonSummary } from "./salon-card";

/** Lista enxuta dos salões perto do cliente, do mais perto para o mais longe. */
export function NearbyList({ salons }: { salons: SalonSummary[] }) {
  return (
    <ul className="flex flex-col divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200/80 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
      {salons.map((s) => (
        <li key={s.id}>
          <Link
            href={`/${s.slug}?pagina=1`}
            className="flex items-center gap-3 px-4 py-3 transition hover:bg-stone-50 dark:hover:bg-stone-800/60"
          >
            {s.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={s.logo_url} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
            ) : (
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-100 font-display text-lg font-semibold text-brand-800 dark:bg-brand-950 dark:text-brand-200">
                {s.name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{s.name}</span>
              {s.rating && s.rating.total > 0 && (
                <span className="block text-xs text-stone-500">
                  <span className="text-amber-500">★</span> {s.rating.average.toFixed(1).replace(".", ",")} ·{" "}
                  {s.rating.total} {s.rating.total === 1 ? "avaliação" : "avaliações"}
                </span>
              )}
              {s.address && <span className="block truncate text-xs text-stone-500">{s.address}</span>}
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              <DistanceBadge meters={s.distance_m} />
              <span className="text-xs font-medium text-brand-700 dark:text-brand-300">Ver ›</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
