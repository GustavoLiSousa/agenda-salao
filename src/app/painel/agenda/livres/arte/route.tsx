import { headers } from "next/headers";
import { freeSlots, toRanges } from "@/lib/free-slots";
import { can } from "@/lib/permissions";
import { hasFeature } from "@/lib/plans";
import { getSalonPlan, requireSalon } from "@/lib/session";
import { freeArt, isArtColor, isArtModel } from "@/lib/free-art";
import { artBackgroundUrl, isArtFileName } from "@/lib/art-backgrounds";
import { addDays, formatTime, isValidDay, todayIn } from "@/lib/time";
import { parseDays } from "../days";

export const dynamic = "force-dynamic";

/**
 * Arte (PNG) com os horários livres do dia, para o profissional postar nas redes.
 * Com dias=3/7/15, mostra um bloco por dia (de um profissional ou de todos).
 * Parâmetros: modelo, cor, fundo (nenhum | capa | nome da foto enviada), formato (feed | story).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const p = url.searchParams;
  const { supabase, membership } = await requireSalon();
  const salon = membership.salon;
  if (!hasFeature(await getSalonPlan(salon.id), "arte_horarios"))
    return new Response("A arte de horários livres não está no plano do salão.", { status: 403 });
  const tz = salon.timezone;
  const day = isValidDay(p.get("data") ?? undefined) ? p.get("data")! : todayIn(tz, 1);
  const onlyMine = !can(membership, "agenda_equipe");
  const prof = onlyMine ? (membership.professional_id ?? "00000000-0000-0000-0000-000000000000") : p.get("prof");

  const days = parseDays(p.get("dias"));
  const last = addDays(day, days - 1);
  const all = await freeSlots(supabase, salon.id, day, last, prof);
  const week =
    days > 1
      ? Array.from({ length: days }, (_, i) => addDays(day, i)).map((d) => ({
          day: d,
          rows: all.map((x) => ({
            pro: x.pro,
            ranges: toRanges(x.byDay.get(d) ?? [], x.pro.slot_step_min, x.dur, tz, x.until),
          })),
        }))
      : null;
  const list = all
    .filter((x) => x.byDay.get(day)?.length)
    .map((x) => {
      const starts = x.byDay.get(day)!;
      return {
        pro: x.pro,
        times: starts.map((s) => formatTime(s, tz)),
        ranges: toRanges(starts, x.pro.slot_step_min, x.dur, tz, x.until),
      };
    });

  const fundo = p.get("fundo") ?? "capa";
  const background =
    fundo === "nenhum"
      ? null
      : fundo === "capa"
        ? (salon.cover_url ?? null)
        : isArtFileName(fundo)
          ? artBackgroundUrl(supabase, salon.id, fundo)
          : null;

  const model = p.get("modelo");
  const color = p.get("cor");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  return freeArt({
    salon,
    list,
    day,
    week,
    lastDay: week ? last : null,
    host,
    model: isArtModel(model) ? model : "etiquetas",
    color: isArtColor(color) ? color : "rosa",
    background,
    format: p.get("formato") === "story" ? "story" : "feed",
  });
}
