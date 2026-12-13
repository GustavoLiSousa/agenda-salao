import Link from "next/link";
import { headers } from "next/headers";
import { CopyButton } from "@/components/copy-button";
import { Card } from "@/components/ui";
import { whatsappLink } from "@/lib/format";
import { hasFeature } from "@/lib/plans";
import { getSalonPlan, requireSalon } from "@/lib/session";
import { freeSlots, toRanges } from "@/lib/free-slots";
import { can } from "@/lib/permissions";
import { addDays, isValidDay, shortDay, todayIn } from "@/lib/time";
import { listArtBackgrounds } from "@/lib/art-backgrounds";
import { parseHex } from "@/lib/brand";
import { ArtStudio } from "./art-studio";
import { DAY_OPTIONS, parseDays } from "./days";

export const metadata = { title: "Horários livres | Agenda Inteligente" };

export default async function LivresPage({
  searchParams,
}: {
  searchParams: Promise<{ data?: string; prof?: string; dias?: string }>;
}) {
  const q = await searchParams;
  const { supabase, membership } = await requireSalon();
  const salon = membership.salon;
  const canArt = hasFeature(await getSalonPlan(salon.id), "arte_horarios");
  const tz = salon.timezone;
  const day = isValidDay(q.data) ? q.data : todayIn(tz, 1);
  const days = parseDays(q.dias);
  const last = addDays(day, days - 1);

  // Funcionário sem acesso à agenda da equipe só divulga os próprios horários
  const onlyMine = !can(membership, "agenda_equipe");
  const { data: allPros } = onlyMine
    ? { data: [] }
    : await supabase
        .from("professionals")
        .select("id, name")
        .eq("salon_id", salon.id)
        .eq("active", true)
        .order("sort_order")
        .order("name")
        .returns<{ id: string; name: string }[]>();
  const proList = allPros ?? [];
  const prof = onlyMine
    ? (membership.professional_id ?? "00000000-0000-0000-0000-000000000000")
    : proList.some((p) => p.id === q.prof)
      ? q.prof!
      : null;
  const proName = proList.find((p) => p.id === prof)?.name;
  const perPro = (await freeSlots(supabase, salon.id, day, last, prof)).map((x) => ({
    pro: x.pro,
    byDay: new Map([...x.byDay].map(([k, list]) => [k, toRanges(list, x.pro.slot_step_min, x.dur, tz, x.until)])),
  }));

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const link = `${proto}://${host}/${salon.slug}/agendar`;

  const lines: string[] = [`✨ Horários livres – ${salon.name}${proName ? ` com ${proName}` : ""}`];
  for (let i = 0; i < days; i++) {
    const d = addDays(day, i);
    const dayLines = perPro
      .filter((x) => x.byDay.get(d)?.length)
      .map((x) => (prof ? x.byDay.get(d)!.join(", ") : `${x.pro.name}: ${x.byDay.get(d)!.join(", ")}`));
    if (!dayLines.length) continue;
    lines.push("", `📅 ${shortDay(d)}`, ...dayLines);
  }
  const hasAny = lines.length > 1;
  lines.push("", `Agende pelo link: ${link}`);
  const text = lines.join("\n");

  const backgrounds = await listArtBackgrounds(supabase, salon.id);
  const brand1 = parseHex(salon.brand_color);

  const qs = (p: Record<string, string>) => {
    const s = new URLSearchParams({ data: day, dias: String(days), ...(prof ? { prof } : {}), ...p });
    if (s.get("prof") === "") s.delete("prof");
    return `/painel/agenda/livres?${s}`;
  };
  const chip = (active: boolean) =>
    `shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium transition ${
      active
        ? "border-brand-600 bg-brand-600 text-white"
        : "border-stone-300 bg-white hover:border-stone-400 dark:border-stone-700 dark:bg-stone-900"
    }`;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <Link href="/painel/agenda" className="text-sm text-brand-700 dark:text-brand-300">
        ‹ Agenda
      </Link>
      <h1 className="font-display text-3xl font-semibold">Horários livres</h1>
      <p className="text-sm text-stone-500">
        Baixe a arte ou copie o texto e poste no seu status, Instagram ou mande para os clientes.
      </p>

      {proList.length > 1 && (
        <section className="flex flex-col gap-1.5">
          <p className="text-sm font-semibold">De quem</p>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <Link href={qs({ prof: "" })} replace scroll={false} className={chip(!prof)}>
              Todos
            </Link>
            {proList.map((p) => (
              <Link key={p.id} href={qs({ prof: p.id })} replace scroll={false} className={chip(prof === p.id)}>
                {p.name}
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-1.5">
        <p className="text-sm font-semibold">Quantos dias</p>
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-stone-200/70 p-1 text-sm dark:bg-stone-800">
          {DAY_OPTIONS.map((n) => (
            <Link
              key={n}
              href={qs({ dias: String(n) })}
              replace
              scroll={false}
              className={`rounded-lg py-1.5 text-center font-medium ${
                n === days ? "bg-white shadow-sm dark:bg-stone-900" : "text-stone-600 dark:text-stone-300"
              }`}
            >
              {n === 1 ? "1 dia" : `${n} dias`}
            </Link>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link
          href={qs({ data: addDays(day, -days) })}
          className="rounded-lg border border-stone-300 px-3 py-1 dark:border-stone-700"
        >
          ‹
        </Link>
        <span className="font-semibold first-letter:uppercase">
          {days === 1 ? shortDay(day) : `${shortDay(day)} a ${shortDay(last)}`}
        </span>
        <Link
          href={qs({ data: addDays(day, days) })}
          className="rounded-lg border border-stone-300 px-3 py-1 dark:border-stone-700"
        >
          ›
        </Link>
      </div>

      <Card>
        {hasAny ? (
          <pre className="whitespace-pre-wrap font-sans text-sm">{text}</pre>
        ) : (
          <p className="text-sm text-stone-500">Nenhum horário livre nesse período.</p>
        )}
      </Card>

      {canArt ? (
        <ArtStudio
          query={{ data: day, dias: String(days), ...(prof ? { prof } : {}) }}
          multiDay={days > 1}
          fileName={`horarios-livres-${day}${days > 1 ? `-${days}dias` : ""}.png`}
          caption={text}
          backgrounds={backgrounds}
          coverUrl={salon.cover_url ?? null}
          canUpload={membership.role === "owner"}
          brandColors={brand1 ? [brand1, parseHex(salon.brand_color_2) ?? brand1] : null}
        />
      ) : (
        membership.role === "owner" && (
        <Card className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span>🔒 A arte pronta para o Instagram não está no seu plano. O texto acima você pode copiar e enviar.</span>
          <Link href="/planos" className="font-semibold text-brand-700 underline dark:text-brand-300">
            Ver os planos
          </Link>
        </Card>
        )
      )}

      {hasAny && (
        <div className="flex flex-wrap gap-2">
          <CopyButton text={text} />
          <a
            href={whatsappLink(null, text)}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg bg-green-600 px-3 py-1.5 text-sm font-semibold text-white"
          >
            Enviar no WhatsApp
          </a>
        </div>
      )}
    </main>
  );
}
