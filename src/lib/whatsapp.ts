import "server-only";
import { sendQrText, type QrConfig } from "./evolution";

/**
 * Envio de WhatsApp por provedor. Cada salão conecta o próprio número
 * (tela Automações). Sem conexão no salão, usa o número da plataforma se
 * as variáveis WHATSAPP_* estiverem na Vercel; senão a mensagem fica como
 * "não enviada" no histórico.
 *
 * Provedores (trocáveis; o resto do sistema não sabe qual é):
 *  - meta: API oficial do WhatsApp (Meta Cloud API). Sem risco de
 *    banimento. Mensagem que a empresa inicia usa modelo aprovado pela Meta:
 *    um modelo "utilidade" (lembretes, vaga, pesquisa, abandonado) e um
 *    "marketing" (campanha de retorno), cada um com um campo de texto {{1}}.
 *  - qrcode (PADRÃO quando a plataforma tem o servidor): WhatsApp ligado
 *    lendo um QR code na tela Automações, pela Evolution API (lib/evolution).
 *    Sem conta no Facebook. Não é oficial: o número pode ser bloqueado se
 *    mandar mensagem em massa.
 *  - zapi: Z-API (https://z-api.io), opção alternativa. Conecta lendo um
 *    QR Code, como o WhatsApp Web. Não é oficial: o número pode ser banido.
 */

export type WhatsAppProvider = "zapi" | "meta" | "qrcode";

export type ZapiConfig = { instance: string; token: string; client_token?: string };
export type MetaConfig = {
  phone_number_id: string;
  access_token: string;
  /** modelo de utilidade: lembretes, vaga aberta, pesquisa, agendamento abandonado */
  template?: string;
  /** modelo de marketing: campanha de retorno (cupom) */
  template_marketing?: string;
  language?: string;
};
export type WhatsAppConnection =
  | { provider: "zapi"; config: ZapiConfig }
  | { provider: "meta"; config: MetaConfig }
  | { provider: "qrcode"; config: QrConfig };

/** Disparos que a Meta cobra como marketing; o resto é utilidade (lembretes, vaga, pesquisa). */
export const isMarketingKind = (kind: string) => kind === "retorno" || kind === "carrinho";

/**
 * Preço aproximado por mensagem no Brasil (tabela da Meta, em reais), só
 * para a estimativa do painel. A cobrança real vem na conta Meta do salão.
 */
export const META_PRICE_BRL = { utility: 0.035, marketing: 0.32 };

export type SendResult = { ok: true; id?: string } | { ok: false; error: string; retry: boolean };

const TIMEOUT_MS = 15_000;

async function post(url: string, headers: Record<string, string>, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, ok: res.ok, json, text };
}

async function sendZapi(cfg: ZapiConfig, phone: string, message: string): Promise<SendResult> {
  const url = `https://api.z-api.io/instances/${encodeURIComponent(cfg.instance)}/token/${encodeURIComponent(cfg.token)}/send-text`;
  const r = await post(url, cfg.client_token ? { "Client-Token": cfg.client_token } : {}, { phone, message });
  if (r.ok && (r.json.zaapId || r.json.messageId || r.json.id)) {
    return { ok: true, id: String(r.json.messageId ?? r.json.zaapId ?? r.json.id) };
  }
  const error = String(r.json.error ?? r.json.message ?? r.text ?? `HTTP ${r.status}`).slice(0, 250);
  // 4xx = configuração errada ou número desconectado: não adianta tentar de novo agora
  return { ok: false, error: `Z-API: ${error}`, retry: r.status >= 500 || r.status === 429 };
}

async function sendMeta(cfg: MetaConfig, phone: string, message: string, kind: string): Promise<SendResult> {
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.phone_number_id)}/messages`;
  // parâmetro de modelo não aceita quebra de linha
  const flat = message.replace(/\s*\n+\s*/g, " · ").replace(/\s{4,}/g, " ").slice(0, 1000);
  // a Meta separa mensagem de marketing (retorno, abandonado) das de utilidade
  const template = (isMarketingKind(kind) ? cfg.template_marketing : undefined) || cfg.template;
  const body = template
    ? {
        messaging_product: "whatsapp",
        to: phone,
        type: "template",
        template: {
          name: template,
          language: { code: cfg.language || "pt_BR" },
          components: [{ type: "body", parameters: [{ type: "text", text: flat }] }],
        },
      }
    : { messaging_product: "whatsapp", to: phone, type: "text", text: { body: message, preview_url: true } };
  const r = await post(url, { Authorization: `Bearer ${cfg.access_token}` }, body);
  const messages = r.json.messages as { id?: string }[] | undefined;
  if (r.ok && messages?.[0]?.id) return { ok: true, id: messages[0].id };
  const err = (r.json.error as { message?: string } | undefined)?.message ?? r.text ?? `HTTP ${r.status}`;
  return { ok: false, error: `Meta: ${String(err).slice(0, 250)}`, retry: r.status >= 500 || r.status === 429 };
}

export async function sendWhatsApp(
  conn: WhatsAppConnection,
  phone: string,
  message: string,
  kind = "teste",
): Promise<SendResult> {
  try {
    if (conn.provider === "zapi") return await sendZapi(conn.config, phone, message);
    if (conn.provider === "qrcode") return await sendQrText(conn.config, phone, message);
    return await sendMeta(conn.config, phone, message, kind);
  } catch (e) {
    return { ok: false, error: `Sem resposta do provedor: ${(e as Error).message}`.slice(0, 250), retry: true };
  }
}

/** Número da plataforma (opcional), para salões que ainda não conectaram o seu. */
export function platformConnection(): WhatsAppConnection | null {
  const provider = (process.env.WHATSAPP_PROVIDER ?? "meta").trim();
  if (provider === "zapi") {
    const instance = (process.env.ZAPI_INSTANCE ?? "").trim();
    const token = (process.env.ZAPI_TOKEN ?? "").trim();
    if (!instance || !token) return null;
    return { provider, config: { instance, token, client_token: (process.env.ZAPI_CLIENT_TOKEN ?? "").trim() || undefined } };
  }
  if (provider === "meta") {
    const phone_number_id = (process.env.META_WA_PHONE_NUMBER_ID ?? "").trim();
    const access_token = (process.env.META_WA_TOKEN ?? "").trim();
    if (!phone_number_id || !access_token) return null;
    return {
      provider,
      config: {
        phone_number_id,
        access_token,
        template: (process.env.META_WA_TEMPLATE ?? "").trim() || undefined,
        template_marketing: (process.env.META_WA_TEMPLATE_MARKETING ?? "").trim() || undefined,
      },
    };
  }
  return null;
}

/**
 * Resposta de texto livre pela API oficial (só vale dentro das 24h depois de
 * a cliente mandar mensagem, que é o caso do atendente).
 */
export async function sendMetaText(cfg: { phone_number_id: string; access_token: string }, to: string, text: string): Promise<SendResult> {
  try {
    const r = await post(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.phone_number_id)}/messages`,
      { Authorization: `Bearer ${cfg.access_token}` },
      { messaging_product: "whatsapp", to, type: "text", text: { preview_url: true, body: text.slice(0, 4000) } },
    );
    const messages = r.json.messages as { id?: string }[] | undefined;
    if (r.ok && messages?.[0]?.id) return { ok: true, id: messages[0].id };
    const err = (r.json.error as { message?: string } | undefined)?.message ?? r.text ?? `HTTP ${r.status}`;
    return { ok: false, error: `Meta: ${String(err).slice(0, 250)}`, retry: r.status >= 500 || r.status === 429 };
  } catch (e) {
    return { ok: false, error: `Sem resposta da Meta: ${(e as Error).message}`.slice(0, 250), retry: true };
  }
}

/** "Bom dia", "Boa tarde" ou "Boa noite" pelo horário de Brasília. */
export function greeting() {
  const h = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date()),
  );
  return h >= 5 && h < 12 ? "Bom dia" : h >= 12 && h < 18 ? "Boa tarde" : "Boa noite";
}

/** Resposta única para quem escreve ao salão: saudação e o link pessoal de agendamento. */
export function linkReplyText(name: string | null, salonName: string, url: string) {
  const first = name?.trim().split(/\s+/)[0];
  return (
    `Olá${first ? `, ${first}` : ""}! ${greeting()} 👋\n` +
    `Aqui é ${salonName}.\n\n` +
    `Para concluirmos seu agendamento, toque no link a seguir. Lá você escolhe o serviço, o profissional, o dia e o horário, passo a passo:\n\n` +
    `${url}\n\n` +
    `O link já abre com a sua conta e vale por 30 minutos.`
  );
}
