import { DayStrip } from "@/components/day-strip";
import { Card, PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import type { requireSalon } from "@/lib/session";
import { addDays, dayKey, formatTime, isValidDay, todayIn, weekdayOf, zonedToDate } from "@/lib/time";
import type { AppointmentStatus } from "@/lib/types";

type Ctx = Awaited<ReturnType<typeof requireSalon>>;
type Row = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  professional_id: string;
  for_name: string | null;
  client: { name: string | null } | null;
  service: { name: string } | null;
  professional: { name: string } | null;
};

const LABEL: Record<AppointmentStatus, string> = {
  confirmed: "Confirmado",
  completed: "Atendido",
  no_show: "Faltou",
  cancelled: "Desmarcado",
};

/** Agenda só para consulta (salão com acesso restrito): sem nenhum botão que grava. */
export async function AgendaConsulta({ supabase, membership, data }: Pick<Ctx, "supabase" | "membership"> & { data?: string }) {
  const { salon } = membership;
  const tz = salon.timezone;
  const today = todayIn(tz);
  const day = isValidDay(data) ? data : today;
  const start = addDays(day, -((weekdayOf(day) + 6) % 7));
  const at = (d: string) => zonedToDate(d, "00:00", tz).toISOString();
  // funcionário sem permissão vê só a própria agenda
  const mine: Record<string, string> = can(membership, "agenda_equipe")
    ? {}
    : { professional_id: membership.professional_id ?? "00000000-0000-0000-0000-000000000000" };
  const [{ data: rows, error }, { data: countRows }] = await Promise.all([
    supabase
      .from("appointments")
      .select(
        "id, starts_at, ends_at, status, professional_id, for_name, client:clients(name), service:services(name), professional:professionals(name)",
      )
      .eq("salon_id", salon.id)
      .neq("status", "cancelled")
      .gte("starts_at", at(day))
      .lt("starts_at", at(addDays(day, 1)))
      .match(mine)
      .order("starts_at")
      .returns<Row[]>(),
    supabase
      .from("appointments")
      .select("starts_at")
      .eq("salon_id", salon.id)
      .neq("status", "cancelled")
      .gte("starts_at", at(start))
      .lt("starts_at", at(addDays(start, 14)))
      .match(mine)
      .returns<{ starts_at: string }[]>(),
  ]);
  const counts: Record<string, number> = {};
  for (const r of countRows ?? []) counts[dayKey(r.starts_at, tz)] = (counts[dayKey(r.starts_at, tz)] ?? 0) + 1;
  const groups = new Map<string, { name: string; items: Row[] }>();
  for (const r of rows ?? []) {
    const g = groups.get(r.professional_id) ?? { name: r.professional?.name ?? "Profissional", items: [] };
    g.items.push(r);
    groups.set(r.professional_id, g);
  }
  const href = (d: string) => `/painel/agenda?data=${d}`;
  const nav = "rounded-lg border border-stone-300 px-3 py-1.5 text-sm dark:border-stone-700";

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <PageHeader title="Agenda" subtitle="Somente consulta" />
      <div className="flex justify-between">
        <a href={href(addDays(day, -7))} className={nav}>
          ‹ Semana anterior
        </a>
        <a href={href(addDays(day, 7))} className={nav}>
          Próxima semana ›
        </a>
      </div>
      <DayStrip start={start} selected={day} today={today} counts={counts} href={href} />
      {groups.size === 0 && (
        <Card>
          <p className="text-sm text-stone-500">
            {error ? "Não consegui carregar a agenda. Tente de novo." : "Nenhum horário marcado neste dia."}
          </p>
        </Card>
      )}
      {[...groups.entries()].map(([id, g]) => (
        <Card key={id} className="p-0">
          <h2 className="border-b border-stone-100 px-4 py-3 font-semibold dark:border-stone-800">{g.name}</h2>
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {g.items.map((r) => {
              const owner = r.client?.name?.trim() || "Cliente";
              return (
                <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="w-12 shrink-0 font-semibold">{formatTime(r.starts_at, tz)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {r.for_name ? `${r.for_name} (de ${owner.split(/\s+/)[0]})` : owner}
                    </span>
                    <span className="block truncate text-sm text-stone-500">
                      {r.service?.name ?? "Serviço"} · até {formatTime(r.ends_at, tz)}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-stone-500">{LABEL[r.status]}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </main>
  );
}
