import Link from "next/link";
import { redirect } from "next/navigation";
import { Avatar, Card, GhostButton, Notice } from "@/components/ui";
import { requireSalon } from "@/lib/session";
import { isValidDay, shortDay, todayIn } from "@/lib/time";
import { DayHoursForm } from "./day-hours-form";
import { clearDayHours } from "./actions";

export const metadata = { title: "Expediente do dia | Agenda Inteligente" };

type Period = { start_time: string; end_time: string };
type Override = Period & { day: string };

const hhmm = (t: string) => t.slice(0, 5);

/**
 * Expediente diferente num dia só (ex.: véspera de Natal das 03:00 às 23:59),
 * sem mexer no horário fixo da semana. Cada profissional muda o seu; o dono escolhe de quem.
 */
export default async function ExpedientePage({
  searchParams,
}: {
  searchParams: Promise<{ prof?: string; data?: string; ok?: string; erro?: string; fora?: string }>;
}) {
  const q = await searchParams;
  const { supabase, membership } = await requireSalon();
  const owner = membership.role === "owner";
  const tz = membership.salon.timezone;
  const today = todayIn(tz);

  const { data: pros } = owner
    ? await supabase
        .from("professionals")
        .select("id, name, photo_url")
        .eq("salon_id", membership.salon.id)
        .eq("active", true)
        .order("name")
        .returns<{ id: string; name: string; photo_url: string | null }[]>()
    : { data: null };
  const pro = owner ? (q.prof ?? membership.professional_id ?? pros?.[0]?.id ?? null) : membership.professional_id;
  if (!pro) redirect("/painel");
  if (owner && pros && !pros.some((p) => p.id === pro)) redirect("/painel/expediente");

  const [{ data: hours }, { data: ovData, error: ovError }] = await Promise.all([
    supabase
      .from("working_hours")
      .select("weekday, start_time, end_time")
      .eq("professional_id", pro)
      .order("start_time")
      .returns<(Period & { weekday: number })[]>(),
    supabase
      .from("working_day_overrides")
      .select("day, start_time, end_time")
      .eq("professional_id", pro)
      .gte("day", today)
      .order("day")
      .order("start_time")
      .limit(200)
      .returns<Override[]>(),
  ]);
  const weekly = Array.from({ length: 7 }, (_, d) => (hours ?? []).filter((h) => h.weekday === d));
  const overrides: Record<string, Period[]> = {};
  for (const o of ovData ?? []) (overrides[o.day] ??= []).push({ start_time: o.start_time, end_time: o.end_time });
  const days = Object.keys(overrides).sort();
  const initialDay = isValidDay(q.data) && q.data >= today ? q.data : today;

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div>
        <h1 className="font-display text-3xl font-semibold">Expediente do dia</h1>
        <p className="mt-1 text-sm text-stone-500">
          Vai trabalhar mais cedo, até mais tarde ou num horário diferente num dia específico? Mude só aquele dia: o
          horário normal da semana continua o mesmo.
        </p>
      </div>

      {ovError && (
        <Notice kind="error">
          Falta atualizar o banco de dados para usar esta tela. Peça ao suporte para rodar a atualização “expediente por
          dia”.
        </Notice>
      )}
      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {q.ok === "1" && <Notice kind="success">Expediente do dia salvo. A agenda desse dia já segue o novo horário.</Notice>}
      {q.ok === "normal" && <Notice>Pronto, o dia voltou ao horário normal da semana.</Notice>}
      {q.fora && (
        <Notice kind="error">
          Atenção: {q.fora} horário{q.fora === "1" ? "" : "s"} já marcado{q.fora === "1" ? " ficou" : "s ficaram"} fora do
          novo expediente. Ninguém foi desmarcado: veja na{" "}
          <Link href={`/painel/agenda?data=${q.data ?? today}`} className="underline">
            Agenda
          </Link>{" "}
          e combine com o cliente.
        </Notice>
      )}

      {owner && (pros ?? []).length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 text-sm [scrollbar-width:none]">
          {(pros ?? []).map((p) => (
            <Link
              key={p.id}
              href={`/painel/expediente?prof=${p.id}${q.data ? `&data=${q.data}` : ""}`}
              replace
              className={`flex shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-3 ${
                p.id === pro
                  ? "border-stone-900 bg-stone-900 text-white dark:border-brand-300 dark:bg-brand-300 dark:text-stone-950"
                  : "border-stone-300 dark:border-stone-700"
              }`}
            >
              <Avatar name={p.name} src={p.photo_url} size={24} />
              {p.id === membership.professional_id ? "Eu" : p.name}
            </Link>
          ))}
        </div>
      )}

      <Card>
        <DayHoursForm
          key={`${pro}|${initialDay}|${days.join(",")}`}
          professionalId={pro}
          today={today}
          initialDay={initialDay}
          weekly={weekly}
          overrides={overrides}
        />
      </Card>

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-lg font-semibold">Dias com horário diferente</h2>
        {days.length ? (
          <ul className="flex flex-col gap-2">
            {days.map((d) => (
              <li
                key={d}
                className="flex items-center gap-3 rounded-2xl border border-stone-200/80 bg-white px-4 py-3 text-sm dark:border-stone-800 dark:bg-stone-900"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium first-letter:uppercase">{shortDay(d)}</span>
                  <span className="text-xs text-stone-500">
                    {overrides[d].map((p) => `${hhmm(p.start_time)} às ${hhmm(p.end_time)}`).join(" e ")}
                  </span>
                </span>
                <Link
                  href={`/painel/expediente?prof=${pro}&data=${d}`}
                  className="text-xs font-medium text-brand-700 dark:text-brand-300"
                >
                  Editar
                </Link>
                <form action={clearDayHours}>
                  <input type="hidden" name="professional_id" value={pro} />
                  <input type="hidden" name="day" value={d} />
                  <GhostButton>↺ Voltar ao normal</GhostButton>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-stone-500">Nenhum dia com horário diferente daqui para frente.</p>
        )}
        <p className="text-xs text-stone-500">
          Para não trabalhar num dia (folga, médico), use{" "}
          <Link href="/painel/ausencias" className="underline">
            Ausências
          </Link>
          .
        </p>
      </section>
    </main>
  );
}
