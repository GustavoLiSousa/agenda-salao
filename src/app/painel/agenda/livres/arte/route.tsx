import { headers } from "next/headers";
import { freeSlots, toRanges } from "@/lib/free-slots";
import { can } from "@/lib/permissions";
import { requireSalon } from "@/lib/session";
import { freeArt, isArtColor, isArtModel } from "@/lib/free-art";
import { artBackgroundUrl, isArtFileName } from "@/lib/art-backgrounds";
import { formatTime, isValidDay, todayIn } from "@/lib/time";

export const dynamic = "force-dynamic";

/**
 * Arte (PNG) com os horários livres do dia, para o profissional postar nas redes.
 * Parâmetros: modelo, cor, fundo (nenhum | capa | nome da foto enviada), formato (feed | story).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const p = url.searchParams;
  const { supabase, membership } = await requireSalon();
  const salon = membership.salon;
  const tz = salon.timezone;
  const day = isValidDay(p.get("data") ?? undefined) ? p.get("data")! : todayIn(tz, 1);
  const onlyMine = !can(membership, "agenda_equipe");
  const prof = onlyMine ? (membership.professional_id ?? "00000000-0000-0000-0000-000000000000") : p.get("prof");

  const list = (await freeSlots(supabase, salon.id, day, day, prof))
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
    host,
    model: isArtModel(model) ? model : "etiquetas",
    color: isArtColor(color) ? color : "rosa",
    background,
    format: p.get("formato") === "story" ? "story" : "feed",
  });
}
