import Link from "next/link";
import { redirect } from "next/navigation";
import { Avatar, Card, GhostButton, Notice } from "@/components/ui";
import { requireSalon } from "@/lib/session";
import { dayKey, formatTime, shortDay, todayIn } from "@/lib/time";
import { AbsenceForm } from "./absence-form";
import { removeAbsence } from "./actions";

export const metadata = { title: "Ausências | Agenda Inteligente" };

type Block = { id: string; starts_at: string; ends_at: string; reason: string | null };

/** Cada profissional registra as próprias ausências futuras (o dono escolhe de quem). */
export default async function AusenciasPage({
  searchParams,
}: {
  searchParams: Promise<{ prof?: string; ok?: string; erro?: string; conflitos?: string }>;
}) {
  const q = await searchParams;
  const { supabase, membership } = await requireSalon();
  const owner = membership.role === "owner";
  const tz = membership.salon.timezone;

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
  if (owner && pros && !pros.some((p) => p.id === pro)) redirect("/painel/ausencias");

  const { data: blocks } = await supabase
    .from("time_blocks")
    .select("id, starts_at, ends_at, reason")
    .eq("professional_id", pro)
    .gt("ends_at", new Date().toISOString())
    .order("starts_at")
    .limit(60)
    .returns<Block[]>();

  const label = (b: Block) => {
    const endAt = new Date(Date.parse(b.ends_at) - 60_000);
    const d1 = dayKey(b.starts_at, tz);
    const d2 = dayKey(endAt, tz);
    const t1 = formatTime(b.starts_at, tz);
    const t2 = formatTime(endAt, tz);
    const allDay = t1 === "00:00" && t2 === "23:59";
    if (allDay) return d1 === d2 ? `${shortDay(d1)} · dia inteiro` : `${shortDay(d1)} até ${shortDay(d2)}`;
    const t2real = formatTime(b.ends_at, tz);
    return d1 === d2 ? `${shortDay(d1)} · ${t1} às ${t2real}` : `${shortDay(d1)} ${t1} até ${shortDay(d2)} ${t2real}`;
  };

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div>
        <h1 className="font-display text-3xl font-semibold">Ausências</h1>
        <p className="mt-1 text-sm text-stone-500">
          Folga, médico, curso ou imprevisto: registre antes e a agenda fecha sozinha nesse período.
        </p>
        <p className="mt-1 text-sm text-stone-500">
          Vai trabalhar num horário diferente num dia só (mais cedo ou até mais tarde)? Use{" "}
          <Link href={`/painel/expediente${pro ? `?prof=${pro}` : ""}`} className="font-medium text-brand-700 underline dark:text-brand-300">
            Expediente do dia
          </Link>
          .
        </p>
      </div>

      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {q.ok === "1" && <Notice kind="success">Ausência registrada.</Notice>}
      {q.ok === "removida" && <Notice>Ausência apagada. Os horários voltaram a ficar livres.</Notice>}
      {q.conflitos && (
        <Notice kind="error">
          Atenção: {q.conflitos} horário{q.conflitos === "1" ? "" : "s"} já marcado{q.conflitos === "1" ? "" : "s"} nesse
          período. Veja na <Link href="/painel/agenda" className="underline">Agenda</Link> e combine com o cliente.
        </Notice>
      )}

      {owner && (pros ?? []).length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 text-sm [scrollbar-width:none]">
          {(pros ?? []).map((p) => (
            <Link
              key={p.id}
              href={`/painel/ausencias?prof=${p.id}`}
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
        <AbsenceForm professionalId={pro} today={todayIn(tz)} />
      </Card>

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-lg font-semibold">Próximas ausências</h2>
        {blocks?.length ? (
          <ul className="flex flex-col gap-2">
            {blocks.map((b) => (
              <li
                key={b.id}
                className="flex items-center gap-3 rounded-2xl border border-stone-200/80 bg-white px-4 py-3 text-sm dark:border-stone-800 dark:bg-stone-900"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium first-letter:uppercase">{label(b)}</span>
                  {b.reason && <span className="text-xs text-stone-500">{b.reason}</span>}
                </span>
                <form action={removeAbsence}>
                  <input type="hidden" name="professional_id" value={pro} />
                  <input type="hidden" name="block_id" value={b.id} />
                  <GhostButton>↺ Desfazer</GhostButton>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-stone-500">Nenhuma ausência marcada daqui para frente.</p>
        )}
      </section>
    </main>
  );
}
