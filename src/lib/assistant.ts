import Anthropic from "@anthropic-ai/sdk";
import { extrasForPrompt, type SalonExtras } from "@/lib/amenities";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MyAppointment } from "./client-area";
import { formatDuration, formatPrice } from "./format";
import { addDays, dayKey, formatLongDate, formatTime, todayIn, zonedToDate } from "./time";
import type { Professional, Service } from "./types";

// Assistente de IA do salão. O cliente (já logado) conversa numa tela do app;
// a IA só usa as mesmas consultas que o cliente faria sozinho (serviços,
// profissionais, horários livres e os próprios agendamentos) e nunca marca
// nada sozinha: ela propõe um horário e o cliente confirma num botão.

/** Modelo econômico: agendar é uma tarefa curta e bem delimitada. */
export const ASSISTANT_MODEL = "claude-haiku-5-5";
/** Mensagens por cliente, por salão, por dia. */
export const ASSISTANT_DAILY_LIMIT = 40;
const MAX_HISTORY = 24;
const MAX_TEXT = 1200;
const MAX_STEPS = 8;
const MAX_RANGE_DAYS = 14;
const DAYS_AHEAD = 60;

export type ChatTurn = { role: "user" | "assistant"; text: string };

export type Proposal = {
  service_id: string;
  service_name: string;
  professional_id: string;
  professional_name: string;
  starts_at: string;
  when_label: string;
  price_label: string;
  duration_label: string;
};

export type AssistantSalon = {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  address: string | null;
  cancel_min_hours: number;
} & SalonExtras;

type Link = { professional_id: string; service_id: string; price_cents: number | null; duration_min: number | null };
export type Catalog = { services: Service[]; professionals: Professional[]; links: Link[] };

export function assistantConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/**
 * O salão tem o assistente no plano? Sem plano escolhido (ou função de planos
 * ainda não instalada no banco) fica liberado, como os demais recursos.
 * Visitante sem login não consegue consultar e recebe "não".
 */
export async function salonHasAssistant(supabase: SupabaseClient, salonId: string) {
  for (const feature of ["assistente_ia", "agente_whatsapp"]) {
    const { data, error } = await supabase.rpc("salon_has_feature", { p_salon: salonId, p_feature: feature });
    // função de planos ainda não instalada no banco: tudo liberado
    if (error) return error.code === "PGRST202" || error.code === "42883";
    if (data === true) return true;
  }
  return false;
}

const tools: Anthropic.Tool[] = [
  {
    name: "servicos_e_profissionais",
    description:
      "Lista os serviços do salão (com preço, duração e descrição) e os profissionais, dizendo quais serviços cada um faz. Use antes de falar de qualquer serviço, preço ou profissional.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "horarios_livres",
    description:
      "Horários livres para um serviço, num intervalo de dias (até 14 dias). Se profissional_id não vier, mostra de todos que fazem o serviço.",
    input_schema: {
      type: "object",
      properties: {
        servico_id: { type: "string", description: "id do serviço (de servicos_e_profissionais)" },
        profissional_id: { type: "string", description: "id do profissional; opcional" },
        data_inicio: { type: "string", description: "primeiro dia, AAAA-MM-DD" },
        data_fim: { type: "string", description: "último dia, AAAA-MM-DD; opcional (padrão: o mesmo dia)" },
      },
      required: ["servico_id", "data_inicio"],
      additionalProperties: false,
    },
  },
  {
    name: "meus_agendamentos",
    description: "Os agendamentos do próprio cliente neste salão: os próximos e os últimos já feitos.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "propor_agendamento",
    description:
      "Mostra ao cliente um cartão com o horário escolhido e o botão Confirmar. Só use quando serviço, profissional, dia e hora estiverem definidos e o horário tiver aparecido em horarios_livres. Não marca sozinho: quem confirma é o cliente.",
    input_schema: {
      type: "object",
      properties: {
        servico_id: { type: "string" },
        profissional_id: { type: "string" },
        data: { type: "string", description: "AAAA-MM-DD" },
        hora: { type: "string", description: "HH:MM (24h)" },
      },
      required: ["servico_id", "profissional_id", "data", "hora"],
      additionalProperties: false,
    },
  },
];

function systemPrompt(salon: AssistantSalon, clientName: string | null) {
  const today = todayIn(salon.timezone);
  const now = formatTime(new Date(), salon.timezone);
  return `Você é o assistente de agendamento do ${salon.name}, dentro do app do salão.
Seu único trabalho é ajudar o cliente a: escolher serviços, conhecer os profissionais, ver horários livres, conferir os próprios agendamentos e marcar um horário.
Se pedirem outra coisa, diga com gentileza que você só cuida de agendamentos deste salão.

Regras:
- Responda em português do Brasil, em tom simpático e direto, com no máximo 4 frases curtas ou uma lista pequena.
- Nunca invente serviço, preço, profissional ou horário: use sempre as ferramentas.
- Não mostre ids ao cliente.
- Ao listar horários, mostre no máximo 6 opções por vez e pergunte qual prefere.
- Quando tudo estiver escolhido, chame propor_agendamento. Depois diga que é só tocar em "Confirmar" no cartão.
- Para cancelar ou remarcar, mande o link do agendamento que vem em meus_agendamentos. ${
    salon.cancel_min_hours > 0
      ? `Cancelamento e remarcação só até ${salon.cancel_min_hours}h antes.`
      : ""
  }
- Formas de pagamento e comodidades: responda só com o que está informado abaixo. Sinal ou dúvidas que você não sabe: oriente a falar com o salão.

Hoje é ${formatLongDate(new Date(), salon.timezone)} (${today}), ${now} no horário do salão.${
    salon.address ? `\nEndereço do salão: ${salon.address}.` : ""
  }${extrasForPrompt(salon)}${clientName ? `\nNome do cliente: ${clientName}.` : ""}`;
}

export async function loadCatalog(supabase: SupabaseClient, salonId: string): Promise<Catalog> {
  const [{ data: services }, { data: pros }] = await Promise.all([
    supabase
      .from("services")
      .select("*")
      .eq("salon_id", salonId)
      .eq("active", true)
      .order("sort_order")
      .order("name")
      .returns<Service[]>(),
    supabase.rpc("public_professionals", { p_salon: salonId }),
  ]);
  const professionals = ((pros ?? []) as Professional[]).filter((p) => p.active !== false);
  const { data: links } = professionals.length
    ? await supabase
        .from("professional_services")
        .select("professional_id, service_id, price_cents, duration_min")
        .in(
          "professional_id",
          professionals.map((p) => p.id),
        )
        .returns<Link[]>()
    : { data: [] as Link[] };
  return { services: services ?? [], professionals, links: links ?? [] };
}

export function priceAndDuration(c: Catalog, serviceId: string, proId: string) {
  const s = c.services.find((x) => x.id === serviceId);
  const l = c.links.find((x) => x.service_id === serviceId && x.professional_id === proId);
  return { price: l?.price_cents ?? s?.price_cents ?? 0, duration: l?.duration_min ?? s?.duration_min ?? 0 };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HOUR = /^\d{1,2}:\d{2}$/;

export async function slotsFor(
  supabase: SupabaseClient,
  proId: string,
  serviceId: string,
  from: string,
  to: string,
): Promise<string[]> {
  const { data } = await supabase.rpc("available_slots", {
    p_professional: proId,
    p_service: serviceId,
    p_from: from,
    p_to: to,
  });
  return ((data ?? []) as { starts_at: string }[]).map((r) => r.starts_at);
}

/**
 * Inícios (na grade do profissional) em que vários serviços cabem um logo
 * depois do outro com o mesmo profissional. Devolve null se o banco ainda não
 * tem a função (SQL não rodado): aí quem chamou usa o jeito antigo.
 */
export async function visitSlotsFor(
  supabase: SupabaseClient,
  proId: string,
  serviceIds: string[],
  from: string,
  to: string,
): Promise<string[] | null> {
  const { data, error } = await supabase.rpc("available_visit_slots", {
    p_professional: proId,
    p_services: serviceIds,
    p_from: from,
    p_to: to,
  });
  if (error) return null;
  return ((data ?? []) as { starts_at: string }[]).map((r) => r.starts_at);
}

type ToolContext = {
  supabase: SupabaseClient;
  salon: AssistantSalon;
  catalog: () => Promise<Catalog>;
  proposal: Proposal | null;
};

async function runTool(name: string, input: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  const { supabase, salon } = ctx;
  const tz = salon.timezone;
  const str = (k: string) => (typeof input[k] === "string" ? (input[k] as string).trim() : "");

  if (name === "servicos_e_profissionais") {
    const c = await ctx.catalog();
    return JSON.stringify({
      servicos: c.services.map((s) => ({
        id: s.id,
        nome: s.name,
        categoria: s.category,
        descricao: s.description,
        preco: formatPrice(s.price_cents),
        duracao: formatDuration(s.duration_min),
      })),
      profissionais: c.professionals.map((p) => ({
        id: p.id,
        nome: p.name,
        sobre: p.bio,
        servicos: c.links
          .filter((l) => l.professional_id === p.id)
          .map((l) => {
            const s = c.services.find((x) => x.id === l.service_id);
            if (!s) return null;
            const pd = priceAndDuration(c, s.id, p.id);
            return { servico_id: s.id, nome: s.name, preco: formatPrice(pd.price), duracao: formatDuration(pd.duration) };
          })
          .filter(Boolean),
      })),
    });
  }

  if (name === "horarios_livres") {
    const c = await ctx.catalog();
    const serviceId = str("servico_id");
    const service = c.services.find((s) => s.id === serviceId);
    if (!service) return "Serviço não encontrado. Use servicos_e_profissionais para ver os ids.";
    const today = todayIn(tz);
    let from = DAY.test(str("data_inicio")) ? str("data_inicio") : today;
    if (from < today) from = today;
    let to = DAY.test(str("data_fim")) ? str("data_fim") : from;
    if (to < from) to = from;
    if (to > addDays(from, MAX_RANGE_DAYS - 1)) to = addDays(from, MAX_RANGE_DAYS - 1);
    if (from > todayIn(tz, DAYS_AHEAD)) return `A agenda só abre até ${DAYS_AHEAD} dias à frente.`;

    const proId = str("profissional_id");
    const pros = c.professionals.filter(
      (p) => (!proId || p.id === proId) && c.links.some((l) => l.professional_id === p.id && l.service_id === serviceId),
    );
    if (!pros.length) return "Nenhum profissional faz esse serviço" + (proId ? " com esse profissional." : ".");

    const result = await Promise.all(
      pros.map(async (p) => {
        const starts = await slotsFor(supabase, p.id, serviceId, from, to);
        const byDay: Record<string, string[]> = {};
        for (const s of starts) {
          const k = dayKey(s, tz);
          const list = (byDay[k] ??= []);
          if (list.length < 24) list.push(formatTime(s, tz));
        }
        return { profissional_id: p.id, profissional: p.name, horarios_por_dia: byDay };
      }),
    );
    return JSON.stringify({ servico: service.name, de: from, ate: to, resultado: result });
  }

  if (name === "meus_agendamentos") {
    const { data } = await supabase.rpc("my_appointments_v2");
    const mine = ((data ?? []) as MyAppointment[]).filter((a) => a.salon_slug === salon.slug);
    const now = Date.now();
    const next = mine.filter((a) => a.status === "confirmed" && Date.parse(a.starts_at) > now).reverse();
    const past = mine.filter((a) => Date.parse(a.starts_at) <= now).slice(0, 3);
    const show = (a: MyAppointment) => ({
      servico: a.service_name,
      profissional: a.professional_name,
      quando: `${formatLongDate(a.starts_at, tz)} às ${formatTime(a.starts_at, tz)}`,
      situacao: a.status,
      link: `/${salon.slug}/agendamento/${a.manage_token}`,
    });
    return JSON.stringify({ proximos: next.map(show), ultimos: past.map(show) });
  }

  if (name === "propor_agendamento") {
    const c = await ctx.catalog();
    const serviceId = str("servico_id");
    const proId = str("profissional_id");
    const day = str("data");
    const hour = str("hora");
    const service = c.services.find((s) => s.id === serviceId);
    const pro = c.professionals.find((p) => p.id === proId);
    if (!service || !pro) return "Serviço ou profissional não encontrado.";
    if (!c.links.some((l) => l.professional_id === proId && l.service_id === serviceId))
      return `${pro.name} não faz ${service.name}.`;
    if (!DAY.test(day) || !HOUR.test(hour)) return "Data ou hora em formato inválido.";
    const wanted = zonedToDate(day, hour.padStart(5, "0"), tz).getTime();
    const free = await slotsFor(supabase, proId, serviceId, day, day);
    const match = free.find((s) => Date.parse(s) === wanted);
    if (!match) {
      return `Esse horário não está livre. Livres nesse dia com ${pro.name}: ${
        free.map((s) => formatTime(s, tz)).join(", ") || "nenhum"
      }.`;
    }
    const pd = priceAndDuration(c, serviceId, proId);
    ctx.proposal = {
      service_id: serviceId,
      service_name: service.name,
      professional_id: proId,
      professional_name: pro.name,
      starts_at: new Date(match).toISOString(),
      when_label: `${formatLongDate(match, tz)} às ${formatTime(match, tz)}`,
      price_label: formatPrice(pd.price),
      duration_label: formatDuration(pd.duration),
    };
    return "Cartão de confirmação mostrado ao cliente. Peça para ele tocar em Confirmar.";
  }

  return "Ferramenta desconhecida.";
}

/** Limpa o histórico que vem do navegador. */
export function cleanHistory(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns = raw
    .filter(
      (t): t is ChatTurn =>
        !!t &&
        typeof t === "object" &&
        (t.role === "user" || t.role === "assistant") &&
        typeof t.text === "string" &&
        t.text.trim().length > 0,
    )
    .map((t) => ({ role: t.role, text: t.text.slice(0, MAX_TEXT) }))
    .slice(-MAX_HISTORY);
  // a conversa precisa começar com o cliente
  while (turns.length && turns[0].role !== "user") turns.shift();
  return turns;
}

export async function runAssistant(opts: {
  supabase: SupabaseClient;
  salon: AssistantSalon;
  clientName: string | null;
  history: ChatTurn[];
}): Promise<{ reply: string; proposal: Proposal | null }> {
  const client = new Anthropic();
  let catalog: Promise<Catalog> | null = null;
  const ctx: ToolContext = {
    supabase: opts.supabase,
    salon: opts.salon,
    catalog: () => (catalog ??= loadCatalog(opts.supabase, opts.salon.id)),
    proposal: null,
  };

  const messages: Anthropic.MessageParam[] = opts.history.map((t) => ({ role: t.role, content: t.text }));
  const system = systemPrompt(opts.salon, opts.clientName);

  for (let step = 0; step < MAX_STEPS; step++) {
    const response = await client.messages.create({
      model: ASSISTANT_MODEL,
      max_tokens: 4000,
      output_config: { effort: "low" },
      system,
      tools,
      messages,
    });

    if (response.stop_reason === "refusal") {
      return { reply: "Desculpe, não consigo ajudar com isso. Posso ajudar a marcar um horário?", proposal: null };
    }

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    const toolUses = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");

    if (response.stop_reason !== "tool_use" || !toolUses.length) {
      return { reply: text || (ctx.proposal ? "Confira os dados e toque em Confirmar." : "Pode repetir?"), proposal: ctx.proposal };
    }

    messages.push({ role: "assistant", content: response.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const t of toolUses) {
      let content: string;
      let isError = false;
      try {
        content = await runTool(t.name, (t.input ?? {}) as Record<string, unknown>, ctx);
      } catch {
        content = "Não foi possível consultar agora.";
        isError = true;
      }
      results.push({ type: "tool_result", tool_use_id: t.id, content, is_error: isError });
    }
    messages.push({ role: "user", content: results });
  }

  return {
    reply: ctx.proposal
      ? "Confira os dados e toque em Confirmar."
      : "Não consegui concluir agora. Pode tentar de novo ou usar a tela de agendamento.",
    proposal: ctx.proposal,
  };
}
