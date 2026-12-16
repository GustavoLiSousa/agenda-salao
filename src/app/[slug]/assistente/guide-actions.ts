"use server";

import { readGuest, rememberGuest, serverSecret } from "@/lib/guest";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { salonFeatures } from "@/lib/plan-public";
import { loadCatalog, priceAndDuration, slotsFor, visitSlotsFor, type Catalog } from "@/lib/assistant";
import { claimTokens, rememberBookingToken } from "@/lib/client-area";
import { deliverAll } from "@/lib/automations";
import { formatDuration, formatPrice } from "@/lib/format";
import { accountPhone, cleanPhone, isValidPhone } from "@/lib/phone";
import { addDays, dayKey, formatLongDate, formatTime, todayIn } from "@/lib/time";

// Atendimento guiado: a cliente toca nas opções (serviços, profissional, dia
// e hora) como numa conversa. Não usa IA, então não custa nada por mensagem.

const DAYS_SHOWN = 21;
const SEARCH_AHEAD = 30;
const MAX_SERVICES = 4;

export type GuideService = {
  id: string;
  name: string;
  category: string | null;
  image_url: string | null;
  price_label: string;
  duration_label: string;
};
export type GuidePro = { id: string; name: string; photo_url: string | null; service_ids: string[] };
export type GuideDay = { key: string; weekday: string; day: string; month: string; today: boolean };
export type GuideStart = {
  error?: string;
  services: GuideService[];
  pros: GuidePro[];
  days: GuideDay[];
  /** quantos serviços dá para juntar na mesma visita (1 se o plano não libera combo) */
  max?: number;
  /** quantas pessoas a mais dá para marcar junto (0 = o salão desligou) */
  party?: number;
  /** nomes já usados em "agendar para mais alguém" (pai: Joãozinho...) */
  people?: string[];
};
export type GuideItem = { service_id: string; professional_id: string; starts_at: string };
export type GuideSlot = {
  time: string;
  when_label: string;
  professional_name: string;
  items: GuideItem[];
  lines: { name: string; price_label: string }[];
  total_label: string;
  total_cents: number;
};
export type GuideSlots = { error?: string; slots: GuideSlot[]; nextDay: string | null };

async function salonBySlug(slug: string) {
  const supabase = await createClient();
  const { data: salon } = await supabase
    .from("salons")
    .select("id, timezone")
    .eq("slug", slug)
    .maybeSingle<{ id: string; timezone: string }>();
  return { supabase, salon };
}

/** Vários serviços na mesma visita só se o plano do salão libera. */
async function maxServicesFor(salonId: string) {
  return (await salonFeatures(salonId))("multi_servicos") ? MAX_SERVICES : 1;
}

async function maxServicesBySlug(slug: string) {
  const { salon } = await salonBySlug(slug);
  return salon ? maxServicesFor(salon.id) : 1;
}

function dayChip(key: string, today: string): GuideDay {
  const d = new Date(`${key}T12:00:00Z`);
  const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("pt-BR", { ...o, timeZone: "UTC" }).format(d).replace(".", "");
  return {
    key,
    weekday: fmt({ weekday: "short" }).toUpperCase(),
    day: fmt({ day: "2-digit" }),
    month: fmt({ month: "short" }).toUpperCase(),
    today: key === today,
  };
}

export async function guideStart(slug: string): Promise<GuideStart> {
  const { supabase, salon } = await salonBySlug(slug);
  if (!salon) return { error: "Salão não encontrado.", services: [], pros: [], days: [] };
  const c = await loadCatalog(supabase, salon.id);
  const offered = new Set(c.links.map((l) => l.service_id));
  const today = todayIn(salon.timezone);
  const [max, party] = await Promise.all([maxServicesFor(salon.id), partyFor(supabase, salon.id)]);
  return {
    max,
    party: party.max,
    people: party.people,
    services: c.services
      .filter((s) => offered.has(s.id))
      .map((s) => ({
        id: s.id,
        name: s.name,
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
    days: Array.from({ length: DAYS_SHOWN }, (_, i) => dayChip(addDays(today, i), today)),
  };
}

/**
 * Agendar para mais alguém: quantas pessoas a mais o salão aceita e os nomes
 * que este cliente já usou. Antes do SQL (agendar_mais_alguem.sql) fica desligado.
 */
async function partyFor(supabase: Awaited<ReturnType<typeof createClient>>, salonId: string) {
  const { data: row } = await supabase.from("salons").select("*").eq("id", salonId).maybeSingle<{ party_max?: number }>();
  const max = typeof row?.party_max === "number" ? row.party_max : 0;
  if (!max) return { max: 0, people: [] as string[] };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  let people: unknown = [];
  if (user) {
    people = (await supabase.rpc("my_companions", { p_salon: salonId })).data;
  } else {
    const saved = await readGuest();
    if (saved) {
      people = (await supabase.rpc("companions_for_phone", { p_secret: serverSecret(), p_salon: salonId, p_phone: saved.phone })).data;
    }
  }
  return { max, people: (Array.isArray(people) ? people : []).map(String).filter(Boolean).slice(0, 8) };
}

const doesAll = (c: Catalog, proId: string, serviceIds: string[]) =>
  serviceIds.every((s) => c.links.some((l) => l.professional_id === proId && l.service_id === s));

/**
 * Horários de início livres num período. Com mais de um serviço, é o mesmo
 * profissional fazendo um em seguida do outro: o segundo começa quando o
 * primeiro termina, e assim por diante.
 */
async function freeStarts(
  supabase: Awaited<ReturnType<typeof createClient>>,
  c: Catalog,
  tz: string,
  serviceIds: string[],
  proIds: string[],
  from: string,
  to: string,
) {
  const out = new Map<number, GuideSlot>();
  await Promise.all(
    proIds.map(async (proId) => {
      const pro = c.professionals.find((p) => p.id === proId)!;
      const pd = serviceIds.map((s) => priceAndDuration(c, s, proId));
      // Vários serviços: o banco diz onde a visita inteira cabe, mesmo que o
      // segundo serviço comece fora da grade (ex.: grade de 1h e Corte de 30 min).
      const visit = serviceIds.length > 1 ? await visitSlotsFor(supabase, proId, serviceIds, from, to) : null;
      const lists = visit ? [visit] : await Promise.all(serviceIds.map((s) => slotsFor(supabase, proId, s, from, to)));
      const sets = lists.map((l) => new Set(l.map((s) => Date.parse(s))));
      for (const start of sets[0]) {
        if (start <= Date.now()) continue;
        let cursor = start;
        const items: GuideItem[] = [];
        let ok = true;
        for (let i = 0; i < serviceIds.length; i++) {
          if (!visit && !sets[i].has(cursor)) {
            ok = false;
            break;
          }
          items.push({ service_id: serviceIds[i], professional_id: proId, starts_at: new Date(cursor).toISOString() });
          cursor += pd[i].duration * 60_000;
        }
        if (!ok) continue;
        const prev = out.get(start);
        if (prev) continue; // sem preferência: fica o primeiro que aparecer
        const total = pd.reduce((sum, x) => sum + x.price, 0);
        out.set(start, {
          time: formatTime(new Date(start), tz),
          when_label: `${formatLongDate(new Date(start), tz)} às ${formatTime(new Date(start), tz)}`,
          professional_name: pro.name,
          items,
          lines: serviceIds.map((s, i) => ({
            name: c.services.find((x) => x.id === s)?.name ?? "",
            price_label: formatPrice(pd[i].price),
          })),
          total_label: formatPrice(total),
          total_cents: total,
        });
      }
    }),
  );
  return [...out.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
}

/** Horários livres no dia escolhido; se não houver, diz qual o próximo dia com vaga. */
export async function guideSlots(slug: string, serviceIds: string[], proId: string, day: string): Promise<GuideSlots> {
  const { supabase, salon } = await salonBySlug(slug);
  if (!salon) return { error: "Salão não encontrado.", slots: [], nextDay: null };
  const tz = salon.timezone;
  const today = todayIn(tz);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < today) day = today;
  const ids = [...new Set(serviceIds)].slice(0, await maxServicesFor(salon.id));

  const c = await loadCatalog(supabase, salon.id);
  if (!ids.length || ids.some((s) => !c.services.some((x) => x.id === s))) {
    return { error: "Esse serviço não está disponível agora.", slots: [], nextDay: null };
  }
  const pros = c.professionals.filter((p) => (!proId || p.id === proId) && doesAll(c, p.id, ids)).map((p) => p.id);
  if (!pros.length) return { error: "Nenhum profissional faz tudo isso junto.", slots: [], nextDay: null };

  const slots = await freeStarts(supabase, c, tz, ids, pros, day, day);
  if (slots.length) return { slots, nextDay: null };
  const later = await freeStarts(supabase, c, tz, ids, pros, addDays(day, 1), addDays(day, SEARCH_AHEAD));
  return { slots: [], nextDay: later.length ? dayKey(later[0].items[0].starts_at, tz) : null };
}

/** Marca o que a cliente escolheu (um serviço ou vários em seguida). */
export async function guideBook(
  slug: string,
  items: GuideItem[],
  typedName: string,
  typedPhone: string,
): Promise<{ error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return guideBookGuest(supabase, slug, items, typedName, typedPhone);

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const name = String(meta.full_name ?? meta.name ?? "").trim() || typedName.trim();
  let phone = accountPhone(meta) ?? "";
  if (!phone) {
    const { data: rows } = await supabase.from("clients").select("phone").eq("user_id", user.id).limit(1);
    phone = String(rows?.[0]?.phone ?? "") || cleanPhone(typedPhone);
  }
  if (!name) return { error: "Informe seu nome." };
  if (!isValidPhone(cleanPhone(phone))) return { error: "Informe seu WhatsApp com DDD." };
  phone = cleanPhone(phone);

  const list = (Array.isArray(items) ? items : []).slice(0, MAX_SERVICES).map((i) => ({
    professional_id: String(i.professional_id),
    service_id: String(i.service_id),
    starts_at: String(i.starts_at),
  }));
  if (!list.length) return { error: "Escolha um horário." };
  if (list.length > 1 && (await maxServicesBySlug(slug)) < list.length)
    return { error: "Este salão agenda um serviço por vez. Escolha só um serviço." };

  let tokens: string[] = [];
  if (list.length === 1) {
    const { data, error } = await supabase.rpc("book_as_guest", {
      p_professional: list[0].professional_id,
      p_service: list[0].service_id,
      p_starts_at: list[0].starts_at,
      p_name: name,
      p_phone: phone,
    });
    if (error) return { error: error.message.replace(/^.*?ERROR:\s*/, "") };
    tokens = [String(data)];
  } else {
    const { data, error } = await supabase.rpc("book_combo_as_guest", { p_items: list, p_name: name, p_phone: phone });
    if (error) return { error: error.message.replace(/^.*?ERROR:\s*/, "") };
    tokens = ((data ?? []) as string[]).map(String);
  }
  if (!tokens.length) return { error: "Não foi possível marcar. Tente de novo." };

  after(deliverAll); // avisa o profissional no celular
  await rememberBookingToken(tokens);
  await claimTokens(supabase, tokens);
  // conta sem nome ou sem WhatsApp: guarda o que ela digitou aqui
  const patch: Record<string, string> = {};
  if (!String(meta.name ?? "").trim() && typedName.trim()) patch.name = typedName.trim();
  if (!accountPhone(meta)) patch.phone = phone;
  if (Object.keys(patch).length) await supabase.auth.updateUser({ data: patch });
  redirect(`/${slug}/agendamento/${tokens[0]}?novo=1`);
}

/** Sem conta (salão com "agendar sem cadastro" ligado): só nome e WhatsApp. */
async function guideBookGuest(
  supabase: Awaited<ReturnType<typeof createClient>>,
  slug: string,
  items: GuideItem[],
  typedName: string,
  typedPhone: string,
): Promise<{ error?: string }> {
  const name = typedName.trim().replace(/\s+/g, " ").slice(0, 80);
  const phone = cleanPhone(typedPhone);
  if (name.length < 2) return { error: "Informe seu nome." };
  if (!isValidPhone(phone)) return { error: "Informe seu WhatsApp com DDD, ex.: 11 99999-9999." };
  const list = (Array.isArray(items) ? items : []).slice(0, MAX_SERVICES).map((i) => ({
    professional_id: String(i.professional_id),
    service_id: String(i.service_id),
    starts_at: String(i.starts_at),
  }));
  if (!list.length) return { error: "Escolha um horário." };
  if (list.length > 1 && (await maxServicesBySlug(slug)) < list.length)
    return { error: "Este salão agenda um serviço por vez. Escolha só um serviço." };

  let tokens: string[] = [];
  const { data, error } =
    list.length === 1
      ? await supabase.rpc("book_without_login", {
          p_secret: serverSecret(),
          p_professional: list[0].professional_id,
          p_service: list[0].service_id,
          p_starts_at: list[0].starts_at,
          p_name: name,
          p_phone: phone,
        })
      : await supabase.rpc("book_combo_without_login", {
          p_secret: serverSecret(),
          p_items: list,
          p_name: name,
          p_phone: phone,
        });
  if (error) {
    const msg = error.message.replace(/^.*?ERROR:\s*/, "");
    if (/entre na sua conta/i.test(msg)) {
      redirect(`/entrar?aba=cliente&next=${encodeURIComponent(`/${slug}/assistente`)}`);
    }
    if (error.code === "PGRST202" || /forbidden/i.test(msg)) {
      return { error: "O agendamento sem cadastro ainda não está pronto neste salão. Entre na sua conta para agendar." };
    }
    return { error: msg };
  }
  tokens = (Array.isArray(data) ? data : [data]).filter(Boolean).map(String);
  if (!tokens.length) return { error: "Não foi possível marcar. Tente de novo." };

  after(deliverAll); // avisa o profissional no celular
  await rememberBookingToken(tokens);
  await rememberGuest(name, phone);
  redirect(`/${slug}/agendamento/${tokens[0]}?novo=1`);
}

export type GuideNear = {
  error?: string;
  /** logo depois de quem já está na visita, de preferência com o mesmo profissional */
  after: GuideSlot | null;
  /** no mesmo horário de quem marcou, com outro profissional livre */
  together: GuideSlot | null;
  /** todos os horários livres do dia (para "outro horário") */
  all: GuideSlot[];
};

/**
 * Horários para a outra pessoa da visita, no mesmo dia. Os horários de quem
 * já está na visita ainda não foram marcados, então são descontados aqui.
 */
export async function guideNear(slug: string, serviceIds: string[], taken: GuideItem[]): Promise<GuideNear> {
  const empty = { after: null, together: null, all: [] };
  const { supabase, salon } = await salonBySlug(slug);
  if (!salon) return { ...empty, error: "Salão não encontrado." };
  const tz = salon.timezone;
  const ids = [...new Set(serviceIds)].slice(0, await maxServicesFor(salon.id));
  const c = await loadCatalog(supabase, salon.id);
  if (!ids.length || ids.some((s) => !c.services.some((x) => x.id === s))) {
    return { ...empty, error: "Esse serviço não está disponível agora." };
  }
  const busy = (Array.isArray(taken) ? taken : []).slice(0, 12).map((t) => {
    const start = Date.parse(String(t.starts_at));
    return { pro: String(t.professional_id), start, end: start + priceAndDuration(c, String(t.service_id), String(t.professional_id)).duration * 60_000 };
  });
  if (!busy.length || busy.some((b) => Number.isNaN(b.start))) return { ...empty, error: "Escolha primeiro o seu horário." };
  const day = dayKey(new Date(busy[0].start).toISOString(), tz);
  const pros = c.professionals.filter((p) => doesAll(c, p.id, ids)).map((p) => p.id);
  if (!pros.length) return { ...empty, error: "Nenhum profissional faz esse serviço." };

  const free = (slot: GuideSlot) =>
    slot.items.every((it) => {
      const start = Date.parse(it.starts_at);
      const end = start + priceAndDuration(c, it.service_id, it.professional_id).duration * 60_000;
      return !busy.some((b) => b.pro === it.professional_id && b.start < end && b.end > start);
    });
  const byPro = new Map<string, GuideSlot[]>();
  await Promise.all(
    pros.map(async (p) => byPro.set(p, (await freeStarts(supabase, c, tz, ids, [p], day, day)).filter(free))),
  );
  const startOf = (s: GuideSlot) => Date.parse(s.items[0].starts_at);
  const NEAR = 90 * 60_000;

  // logo depois: primeiro com o profissional de quem marcou, senão com qualquer um
  const anchor = busy[0].pro;
  const anchorEnd = Math.max(...busy.filter((b) => b.pro === anchor).map((b) => b.end));
  const allEnd = Math.max(...busy.map((b) => b.end));
  let afterSlot =
    (byPro.get(anchor) ?? []).find((s) => startOf(s) >= anchorEnd && startOf(s) - anchorEnd <= NEAR) ?? null;
  if (!afterSlot) {
    afterSlot =
      pros
        .flatMap((p) => byPro.get(p) ?? [])
        .filter((s) => startOf(s) >= allEnd && startOf(s) - allEnd <= NEAR)
        .sort((a, b) => startOf(a) - startOf(b))[0] ?? null;
  }
  // junto: mesmo horário de início de quem marcou, com outro profissional
  const together =
    pros
      .filter((p) => p !== anchor)
      .map((p) => (byPro.get(p) ?? []).find((s) => startOf(s) === busy[0].start))
      .find(Boolean) ?? null;

  const merged = new Map<number, GuideSlot>();
  for (const p of [anchor, ...pros.filter((x) => x !== anchor)]) {
    for (const s of byPro.get(p) ?? []) if (!merged.has(startOf(s))) merged.set(startOf(s), s);
  }
  const all = [...merged.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  return { after: afterSlot, together: together && afterSlot && startOf(together) === startOf(afterSlot) ? null : together, all };
}

export type PartyItem = GuideItem & { for_name?: string | null };

/** Marca a visita inteira de uma vez: quem marcou + as outras pessoas. */
export async function guideBookParty(
  slug: string,
  items: PartyItem[],
  typedName: string,
  typedPhone: string,
): Promise<{ error?: string }> {
  const list = (Array.isArray(items) ? items : []).slice(0, 12).map((i) => ({
    professional_id: String(i.professional_id),
    service_id: String(i.service_id),
    starts_at: String(i.starts_at),
    for_name: i.for_name ? String(i.for_name).trim().replace(/\s+/g, " ").slice(0, 60) : null,
  }));
  if (!list.some((i) => i.for_name)) return guideBook(slug, list, typedName, typedPhone);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  let name = typedName.trim().replace(/\s+/g, " ").slice(0, 80);
  let phone = cleanPhone(typedPhone);
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  if (user) {
    name = String(meta.full_name ?? meta.name ?? "").trim() || name;
    let own = accountPhone(meta) ?? "";
    if (!own) {
      const { data: rows } = await supabase.from("clients").select("phone").eq("user_id", user.id).limit(1);
      own = String(rows?.[0]?.phone ?? "");
    }
    if (own) phone = cleanPhone(own);
  }
  if (name.length < 2) return { error: "Informe seu nome." };
  if (!isValidPhone(phone)) return { error: "Informe seu WhatsApp com DDD, ex.: 11 99999-9999." };

  const { data, error } = user
    ? await supabase.rpc("book_party_as_guest", { p_items: list, p_name: name, p_phone: phone })
    : await supabase.rpc("book_party_without_login", { p_secret: serverSecret(), p_items: list, p_name: name, p_phone: phone });
  if (error) {
    const msg = error.message.replace(/^.*?ERROR:\s*/, "");
    if (!user && /entre na sua conta/i.test(msg)) {
      redirect(`/entrar?aba=cliente&next=${encodeURIComponent(`/${slug}/assistente`)}`);
    }
    if (error.code === "PGRST202") return { error: "Agendar para mais alguém ainda não está ativo neste salão. Marque um horário de cada vez." };
    if (/forbidden/i.test(msg)) return { error: "O agendamento sem cadastro ainda não está pronto neste salão. Entre na sua conta para agendar." };
    return { error: msg };
  }
  const tokens = ((data ?? []) as string[]).map(String).filter(Boolean);
  if (!tokens.length) return { error: "Não foi possível marcar. Tente de novo." };

  after(deliverAll); // avisa os profissionais no celular
  await rememberBookingToken(tokens);
  if (user) {
    await claimTokens(supabase, tokens);
    const patch: Record<string, string> = {};
    if (!String(meta.name ?? "").trim() && typedName.trim()) patch.name = typedName.trim();
    if (!accountPhone(meta)) patch.phone = phone;
    if (Object.keys(patch).length) await supabase.auth.updateUser({ data: patch });
  } else {
    await rememberGuest(name, phone);
  }
  redirect(`/${slug}/agendamento/${tokens[0]}?novo=1`);
}

/** Dia cheio: entra na lista de espera e é avisada se alguém desmarcar. */
export async function guideWaitlist(
  slug: string,
  serviceId: string,
  proId: string | null,
  day: string,
  typedName: string,
  typedPhone: string,
): Promise<{ error?: string; token?: string }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "Escolha o dia." };
  const { supabase, salon } = await salonBySlug(slug);
  if (!salon) return { error: "Salão não encontrado." };
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let name = typedName.trim().replace(/\s+/g, " ").slice(0, 80);
  let phone = cleanPhone(typedPhone);
  if (user) {
    const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
    name = String(meta.full_name ?? meta.name ?? "").trim() || name;
    let own = accountPhone(meta) ?? "";
    if (!own) {
      const { data: rows } = await supabase.from("clients").select("phone").eq("user_id", user.id).limit(1);
      own = String(rows?.[0]?.phone ?? "");
    }
    if (own) phone = cleanPhone(own);
  }
  if (name.length < 2) return { error: "Informe seu nome." };
  if (!isValidPhone(phone)) return { error: "Informe seu WhatsApp com DDD, ex.: 11 99999-9999." };

  const { data, error } = await supabase.rpc("join_waitlist", {
    p_salon: salon.id,
    p_service: serviceId,
    p_professional: proId || null,
    p_day: day,
    p_name: name,
    p_phone: phone,
  });
  if (error) {
    if (error.code === "PGRST202") return { error: "A lista de espera ainda não está ativa neste salão." };
    return { error: error.message.replace(/^.*?ERROR:\s*/, "") };
  }
  if (!user) await rememberGuest(name, phone);
  return { token: String(data) };
}

export async function guideLeaveWaitlist(token: string) {
  const supabase = await createClient();
  await supabase.rpc("leave_waitlist", { p_token: token });
}
