import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { reportError } from "@/lib/report-error";
import { supabaseEnv } from "@/lib/supabase/env";
import { sendMetaText } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Config = {
  salon_id: string;
  slug: string;
  name: string;
  enabled: boolean;
  verify_token: string;
  app_secret: string | null;
  phone_number_id: string | null;
  access_token: string | null;
  has_feature: boolean;
};

function server() {
  const secret = (process.env.PUSH_SERVER_SECRET ?? "").trim();
  const { url, key } = supabaseEnv();
  if (!secret || !url || !key) return null;
  return { secret, supabase: createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) };
}

async function loadConfig(slug: string) {
  const s = server();
  if (!s || !/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const { data } = await s.supabase.rpc("server_wa_config", { p_secret: s.secret, p_slug: slug });
  const cfg = (Array.isArray(data) ? data[0] : data) as Config | undefined;
  return cfg ? { ...s, cfg } : null;
}

/** "Bom dia", "Boa tarde" ou "Boa noite" pelo horário de Brasília. */
function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return h >= 5 && h < 12 ? "Bom dia" : h >= 12 && h < 18 ? "Boa tarde" : "Boa noite";
}

const siteUrl = (req: Request) =>
  (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "") || new URL(req.url).origin;

/** Meta confere o endereço do webhook: devolve o desafio se o token de verificação bater. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const u = new URL(req.url);
  const ctx = await loadConfig(slug);
  if (
    ctx &&
    u.searchParams.get("hub.mode") === "subscribe" &&
    u.searchParams.get("hub.verify_token") === ctx.cfg.verify_token
  ) {
    return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("forbidden", { status: 403 });
}

type Inbound = {
  entry?: {
    changes?: {
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: { wa_id?: string; profile?: { name?: string } }[];
        messages?: { from?: string; type?: string }[];
      };
    }[];
  }[];
};

/**
 * Mensagem nova no WhatsApp do salão: responde uma única vez (a cada 6 horas
 * por número) com o link pessoal que abre o assistente já com a conta da cliente.
 * Sem conversa fora do contexto: a resposta é sempre a mesma, curta.
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const raw = await req.text();
  const ctx = await loadConfig(slug);
  // A Meta reenvia o que não recebe 200; o que não é para nós só é ignorado.
  if (!ctx || !ctx.cfg.enabled || !ctx.cfg.has_feature || !ctx.cfg.app_secret || !ctx.cfg.access_token || !ctx.cfg.phone_number_id) {
    return new Response("ok");
  }

  // Assinatura da Meta: prova que a mensagem veio mesmo do WhatsApp
  const sig = req.headers.get("x-hub-signature-256") ?? "";
  const expected = `sha256=${createHmac("sha256", ctx.cfg.app_secret).update(raw).digest("hex")}`;
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return new Response("invalid signature", { status: 401 });
  }

  let body: Inbound;
  try {
    body = JSON.parse(raw) as Inbound;
  } catch {
    return new Response("ok");
  }

  const base = siteUrl(req);
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value;
      if (change.field !== "messages" || v?.metadata?.phone_number_id !== ctx.cfg.phone_number_id) continue;
      for (const m of v.messages ?? []) {
        if (!m.from) continue;
        const name = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name ?? null;
        const { data: token } = await ctx.supabase.rpc("server_wa_issue_link", {
          p_secret: ctx.secret,
          p_salon: ctx.cfg.salon_id,
          p_phone: m.from,
          p_name: name,
        });
        if (!token) continue; // já respondeu este número há pouco
        const first = name?.trim().split(/\s+/)[0];
        const text =
          `Olá${first ? `, ${first}` : ""}! ${greeting()} 👋\n` +
          `Aqui é ${ctx.cfg.name}.\n\n` +
          `Para concluirmos seu agendamento, toque no link a seguir. Lá você escolhe o serviço, o profissional, o dia e o horário, passo a passo:\n\n` +
          `${base}/w/${token}\n\n` +
          `O link já abre com a sua conta e vale por 30 minutos.`;
        const sent = await sendMetaText(
          { phone_number_id: ctx.cfg.phone_number_id, access_token: ctx.cfg.access_token },
          m.from,
          text,
        );
        if (!sent.ok) {
          await reportError({ source: "servidor", message: `Atendente WhatsApp não respondeu: ${sent.error}`, path: `/api/whatsapp/${slug}` });
        }
      }
    }
  }
  return new Response("ok");
}
