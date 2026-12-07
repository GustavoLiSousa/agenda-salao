"use server";

import { createClient } from "@/lib/supabase/server";
import { loadCatalog, priceAndDuration, slotsFor, type Proposal } from "@/lib/assistant";
import { formatDuration, formatPrice } from "@/lib/format";
import { addDays, dayKey, formatLongDate, formatTime, todayIn } from "@/lib/time";

// Atendimento guiado: o cliente toca nas opções (serviço, profissional, dia,
// hora) e confirma. Não usa IA, então não custa nada e não depende de chave.

const DAYS_SHOWN = 14;
const SEARCH_AHEAD = 30;

export type GuideService = {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  image_url: string | null;
  price_label: string;
  duration_label: string;
};
export type GuidePro = { id: string; name: string; photo_url: string | null; service_ids: string[] };
export type GuideDay = { key: string; label: string };
export type GuideStart = { error?: string; services: GuideService[]; pros: GuidePro[]; days: GuideDay[] };
export type GuideSlot = { time: string; proposal: Proposal };
export type GuideSlots = { error?: string; day: string; dayLabel: string; moved: boolean; slots: GuideSlot[] };

async function salonBySlug(slug: string) {
  const supabase = await createClient();
  const { data: salon } = await supabase
    .from("salons")
    .select("id, timezone")
    .eq("slug", slug)
    .maybeSingle<{ id: string; timezone: string }>();
  return { supabase, salon };
}

function dayLabel(day: string, today: string) {
  if (day === today) return "Hoje";
  if (day === addDays(today, 1)) return "Amanhã";
  const d = new Date(`${day}T12:00:00Z`);
  const wd = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" }).format(d).replace(".", "");
  const dm = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(d);
  return `${wd.charAt(0).toUpperCase()}${wd.slice(1)} ${dm}`;
}

export async function guideStart(slug: string): Promise<GuideStart> {
  const { supabase, salon } = await salonBySlug(slug);
  if (!salon) return { error: "Salão não encontrado.", services: [], pros: [], days: [] };
  const c = await loadCatalog(supabase, salon.id);
  const offered = new Set(c.links.map((l) => l.service_id));
  const today = todayIn(salon.timezone);
  return {
    services: c.services
      .filter((s) => offered.has(s.id))
      .map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        category: s.category,
        image_url: s.image_url ?? null,
        price_label: formatPrice(s.price_cents),
        duration_label: formatDuration(s.duration_min),
      })),
    pros: c.professionals.map((p) => ({
      id: p.id,
      name: p.name,
      photo_url: p.photo_url,
      service_ids: c.links.filter((l) => l.professional_id === p.id).map((l) => l.service_id),
    })),
    days: Array.from({ length: DAYS_SHOWN }, (_, i) => {
      const key = addDays(today, i);
      return { key, label: dayLabel(key, today) };
    }),
  };
}

/**
 * Horários livres num dia. Sem profissional escolhido, junta os de todos que
 * fazem o serviço. Se o dia estiver cheio, procura o próximo dia com vaga.
 */
export async function guideSlots(slug: string, serviceId: string, proId: string, day: string): Promise<GuideSlots> {
  const empty = { day, dayLabel: "", moved: false, slots: [] as GuideSlot[] };
  const { supabase, salon } = await salonBySlug(slug);
  if (!salon) return { ...empty, error: "Salão não encontrado." };
  const tz = salon.timezone;
  const today = todayIn(tz);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < today) day = today;

  const c = await loadCatalog(supabase, salon.id);
  const service = c.services.find((s) => s.id === serviceId);
  const pros = c.professionals.filter(
    (p) => (!proId || p.id === proId) && c.links.some((l) => l.professional_id === p.id && l.service_id === serviceId),
  );
  if (!service || !pros.length) return { ...empty, error: "Esse serviço não está disponível agora." };

  // um pedido por profissional cobre o dia escolhido e os seguintes
  const to = addDays(day, SEARCH_AHEAD);
  const lists = await Promise.all(pros.map(async (p) => ({ p, starts: await slotsFor(supabase, p.id, serviceId, day, to) })));

  const byTime = new Map<number, GuideSlot>();
  for (const { p, starts } of lists) {
    for (const s of starts) {
      const t = Date.parse(s);
      if (t <= Date.now() || byTime.has(t)) continue;
      const pd = priceAndDuration(c, serviceId, p.id);
      byTime.set(t, {
        time: formatTime(s, tz),
        proposal: {
          service_id: serviceId,
          service_name: service.name,
          professional_id: p.id,
          professional_name: p.name,
          starts_at: new Date(t).toISOString(),
          when_label: `${formatLongDate(s, tz)} às ${formatTime(s, tz)}`,
          price_label: formatPrice(pd.price),
          duration_label: formatDuration(pd.duration),
        },
      });
    }
  }
  const all = [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  const firstDay = all.length ? dayKey(all[0].proposal.starts_at, tz) : null;
  if (!firstDay) return { ...empty, dayLabel: dayLabel(day, today) };
  const slots = all.filter((s) => dayKey(s.proposal.starts_at, tz) === firstDay);
  return { day: firstDay, dayLabel: dayLabel(firstDay, today), moved: firstDay !== day, slots };
}
