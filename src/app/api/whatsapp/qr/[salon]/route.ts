import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { inboundFrom, sendQrText } from "@/lib/evolution";
import { reportError } from "@/lib/report-error";
import { supabaseEnv } from "@/lib/supabase/env";
import { linkReplyText } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Config = { salon_id: string; slug: string; name: string; enabled: boolean; hook: string | null; instance: string | null; has_feature: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Avisos do WhatsApp conectado por QR code (Evolution API). Quando uma cliente
 * escreve ao salão, responde uma vez (a cada 6 horas por número) com a
 * saudação e o link pessoal que abre o atendimento passo a passo.
 * O endereço leva um segredo (?k=) só deste salão.
 */
export async function POST(req: Request, { params }: { params: Promise<{ salon: string }> }) {
  const { salon } = await params;
  const k = new URL(req.url).searchParams.get("k") ?? "";
  const secret = (process.env.PUSH_SERVER_SECRET ?? "").trim();
  const { url, key } = supabaseEnv();
  // a Evolution repete o que não recebe 200; o que não é para nós só é ignorado
  if (!secret || !url || !key || !UUID.test(salon) || !k) return new Response("ok");

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response("ok");
  }
  const inbound = inboundFrom(body);
  if (!inbound.length) return new Response("ok");

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await supabase.rpc("server_wa_qr_config", { p_secret: secret, p_salon: salon });
  const cfg = (Array.isArray(data) ? data[0] : data) as Config | undefined;
  if (!cfg?.hook || !cfg.instance || !same(k, cfg.hook)) return new Response("forbidden", { status: 403 });
  if (!cfg.enabled || !cfg.has_feature) return new Response("ok");

  const base =
    (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "") || new URL(req.url).origin;

  // responde rápido para a Evolution e manda as mensagens logo depois
  after(async () => {
    for (const m of inbound) {
      const { data: token } = await supabase.rpc("server_wa_issue_link", {
        p_secret: secret,
        p_salon: cfg.salon_id,
        p_phone: m.phone,
        p_name: m.name,
      });
      if (!token) continue; // já respondeu este número há pouco
      const sent = await sendQrText(
        { instance: cfg.instance!, hook: cfg.hook! },
        m.phone,
        linkReplyText(m.name, cfg.name, `${base}/w/${token}`),
      );
      if (!sent.ok) {
        await reportError({ source: "servidor", message: `Resposta do WhatsApp (QR code) não saiu: ${sent.error}`, path: `/api/whatsapp/qr` });
      }
    }
  });
  return new Response("ok");
}
