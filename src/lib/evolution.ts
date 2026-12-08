import "server-only";

/**
 * WhatsApp por QR code (Evolution API, programa grátis que roda num servidor
 * da plataforma). Um servidor atende todos os salões: cada salão é uma
 * "instância" que o dono liga lendo o QR code na tela Automações, como no
 * WhatsApp Web. Não precisa de conta no Facebook nem de modelo aprovado.
 *
 * Não é a API oficial: o WhatsApp pode bloquear números que mandam muita
 * mensagem para quem não conhece. Por isso há limite mensal, pausa entre
 * mensagens e só vai mensagem para quem já é cliente do salão.
 *
 * Variáveis na Vercel: EVOLUTION_API_URL e EVOLUTION_API_KEY (a chave global).
 */

const TIMEOUT_MS = 20_000;

export type QrConfig = { instance: string; hook: string; number?: string };
export type QrState = "open" | "connecting" | "close" | "missing";

export function evolutionEnv() {
  const url = (process.env.EVOLUTION_API_URL ?? "").trim().replace(/\/+$/, "");
  const key = (process.env.EVOLUTION_API_KEY ?? "").trim();
  return url && key ? { url, key } : null;
}

/** Nome fixo da instância de cada salão. */
export const instanceFor = (salonId: string) => `ai${salonId.replace(/-/g, "")}`;

async function call(method: "GET" | "POST" | "DELETE", path: string, body?: unknown) {
  const env = evolutionEnv();
  if (!env) throw new Error("O WhatsApp por QR code ainda não foi ligado na plataforma.");
  const res = await fetch(`${env.url}/${path}`, {
    method,
    headers: { apikey: env.key, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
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

const EVENTS = ["MESSAGES_UPSERT", "CONNECTION_UPDATE"];

function qrFrom(json: Record<string, unknown>): string | null {
  const q = (json.qrcode ?? json) as { base64?: unknown };
  const b = typeof q?.base64 === "string" ? q.base64 : null;
  return b ? (b.startsWith("data:") ? b : `data:image/png;base64,${b}`) : null;
}

/**
 * Cria (ou reabre) a instância do salão e devolve o QR code para ler.
 * Também aponta o webhook para o app, para a resposta automática com o link.
 */
export async function startQr(instance: string, webhookUrl: string): Promise<{ state: QrState; qr: string | null; error?: string }> {
  const webhook = { enabled: true, url: webhookUrl, byEvents: false, base64: false, events: EVENTS };
  const created = await call("POST", "instance/create", {
    instanceName: instance,
    integration: "WHATSAPP-BAILEYS",
    qrcode: true,
    rejectCall: false,
    groupsIgnore: true,
    alwaysOnline: false,
    readMessages: false,
    syncFullHistory: false,
    webhook,
  });
  if (created.ok) {
    const qr = qrFrom(created.json);
    if (qr) return { state: "connecting", qr };
  } else {
    // já existe: só garante o webhook e pede um QR novo
    await call("POST", `webhook/set/${instance}`, { webhook }).catch(() => null);
  }
  const state = await qrState(instance);
  if (state === "open") return { state, qr: null };
  if (state === "missing") {
    const msg = String((created.json.response as { message?: unknown } | undefined)?.message ?? created.json.message ?? created.text);
    return { state, qr: null, error: `Não foi possível criar a conexão: ${msg.slice(0, 200)}` };
  }
  return { state, qr: await freshQr(instance) };
}

/** QR code novo (o anterior vale uns 40 segundos). */
export async function freshQr(instance: string) {
  const r = await call("GET", `instance/connect/${instance}`);
  return r.ok ? qrFrom(r.json) : null;
}

export async function qrState(instance: string): Promise<QrState> {
  const r = await call("GET", `instance/connectionState/${instance}`);
  if (r.status === 404) return "missing";
  const state = String((r.json.instance as { state?: unknown } | undefined)?.state ?? r.json.state ?? "");
  return state === "open" || state === "connecting" ? state : "close";
}

/** Número que leu o QR (para mostrar na tela). */
export async function qrNumber(instance: string): Promise<string | null> {
  const r = await call("GET", `instance/fetchInstances?instanceName=${encodeURIComponent(instance)}`);
  const list = (Array.isArray(r.json) ? r.json : Array.isArray((r.json as { value?: unknown }).value) ? (r.json as { value: unknown[] }).value : []) as {
    ownerJid?: string;
    owner?: string;
    instance?: { owner?: string };
  }[];
  const jid = list[0]?.ownerJid ?? list[0]?.owner ?? list[0]?.instance?.owner ?? "";
  const digits = String(jid).split("@")[0].split(":")[0].replace(/\D/g, "");
  return digits.length >= 10 ? digits : null;
}

/** Desliga o número do salão e apaga a instância. */
export async function dropQr(instance: string) {
  await call("DELETE", `instance/logout/${instance}`).catch(() => null);
  await call("DELETE", `instance/delete/${instance}`).catch(() => null);
}

export type SendResult = { ok: true; id?: string } | { ok: false; error: string; retry: boolean };

/**
 * Envia texto. A pausa com "digitando..." deixa o envio com cara de gente e
 * ajuda a não ser confundido com robô de spam.
 */
export async function sendQrText(cfg: QrConfig, phone: string, text: string): Promise<SendResult> {
  const r = await call("POST", `message/sendText/${cfg.instance}`, {
    number: phone.replace(/\D/g, ""),
    text,
    delay: 1200 + Math.floor(Math.random() * 1800),
    linkPreview: true,
  });
  const id = (r.json.key as { id?: string } | undefined)?.id;
  if (r.ok && id) return { ok: true, id };
  const raw = r.json.response ?? r.json.message ?? r.text ?? `HTTP ${r.status}`;
  const error = (typeof raw === "string" ? raw : JSON.stringify(raw)).slice(0, 250);
  // 400/404: número sem WhatsApp ou salão desconectado; não adianta repetir já
  return { ok: false, error: `WhatsApp (QR code): ${error}`, retry: r.status >= 500 || r.status === 429 };
}

type Upsert = {
  key?: { remoteJid?: string; remoteJidAlt?: string; senderPn?: string; fromMe?: boolean };
  pushName?: string;
  message?: Record<string, unknown> | null;
  messageType?: string;
};

/** Mensagens novas de clientes (sem grupos, status, nem as que o salão mandou). */
export function inboundFrom(body: unknown): { phone: string; name: string | null }[] {
  const b = (body ?? {}) as { event?: string; data?: Upsert | Upsert[] };
  const event = String(b.event ?? "").toLowerCase().replace(/[._-]/g, "");
  if (event !== "messagesupsert") return [];
  const list = Array.isArray(b.data) ? b.data : b.data ? [b.data] : [];
  const out: { phone: string; name: string | null }[] = [];
  for (const m of list) {
    const k = m.key ?? {};
    if (k.fromMe || !m.message) continue;
    const jid = String(k.remoteJid ?? "");
    if (jid.endsWith("@g.us") || jid.endsWith("@broadcast") || jid.endsWith("@newsletter")) continue;
    // contas novas do WhatsApp chegam com um id (@lid) no lugar do número
    const real = jid.endsWith("@s.whatsapp.net") ? jid : String(k.remoteJidAlt ?? k.senderPn ?? "");
    const phone = real.split("@")[0].split(":")[0].replace(/\D/g, "");
    if (phone.length < 10 || phone.length > 15) continue;
    out.push({ phone, name: m.pushName?.trim() || null });
  }
  return out;
}
