"use server";

import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { dropQr, evolutionEnv, freshQr, instanceFor, qrNumber, qrState, startQr, type QrState } from "@/lib/evolution";
import { requireOwner } from "@/lib/session";
import { supabaseEnv } from "@/lib/supabase/env";

export type QrResult = { state: QrState; qr?: string | null; number?: string | null; error?: string };

const clean = (m: string) => m.replace(/^.*?ERROR:\s*/, "");

async function origin() {
  const fixed = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (fixed) return fixed;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host") ?? ""}`;
}

/** Segredo do webhook já salvo para o salão (o dono não consegue ler). */
async function savedHook(salonId: string): Promise<string | null> {
  const secret = (process.env.PUSH_SERVER_SECRET ?? "").trim();
  const { url, key } = supabaseEnv();
  if (!secret || !url || !key) return null;
  const anon = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await anon.rpc("server_wa_qr_config", { p_secret: secret, p_salon: salonId });
  const row = (Array.isArray(data) ? data[0] : data) as { hook?: string | null } | undefined;
  return row?.hook ?? null;
}

/** Botão "Conectar com QR code": cria a conexão do salão e devolve o QR. */
export async function connectQr(): Promise<QrResult> {
  const { supabase, membership } = await requireOwner();
  if (!evolutionEnv()) return { state: "missing", error: "O WhatsApp por QR code ainda não foi ligado na plataforma." };
  const salonId = membership.salon.id;
  const instance = instanceFor(salonId);
  const hook = (await savedHook(salonId)) ?? randomBytes(24).toString("hex");
  const webhookUrl = `${await origin()}/api/whatsapp/qr/${salonId}?k=${hook}`;
  try {
    const res = await startQr(instance, webhookUrl);
    if (res.error) return { state: "missing", error: res.error };
    const number = res.state === "open" ? await qrNumber(instance) : null;
    const { error } = await supabase.rpc("save_salon_whatsapp", {
      p_salon: salonId,
      p_provider: "qrcode",
      p_config: number ? { instance, hook, number } : { instance, hook },
    });
    if (error) {
      return {
        state: "missing",
        error: /qrcode|check constraint|provedor/i.test(error.message)
          ? "Falta rodar no Supabase o arquivo fase10_whatsapp_qrcode.sql."
          : clean(error.message),
      };
    }
    if (res.state === "open") revalidatePath("/painel/automacoes");
    return { state: res.state, qr: res.qr, number };
  } catch (e) {
    return { state: "missing", error: `Sem resposta do servidor do WhatsApp: ${(e as Error).message}`.slice(0, 200) };
  }
}

/** A tela pergunta a cada poucos segundos se o QR já foi lido. */
export async function checkQr(wantQr: boolean): Promise<QrResult> {
  const { supabase, membership } = await requireOwner();
  if (!evolutionEnv()) return { state: "missing" };
  const salonId = membership.salon.id;
  const instance = instanceFor(salonId);
  try {
    const state = await qrState(instance);
    if (state === "open") {
      const number = await qrNumber(instance);
      const hook = await savedHook(salonId);
      if (hook && number) {
        await supabase.rpc("save_salon_whatsapp", { p_salon: salonId, p_provider: "qrcode", p_config: { instance, hook, number } });
      }
      revalidatePath("/painel/automacoes");
      return { state, number };
    }
    return { state, qr: wantQr && state !== "missing" ? await freshQr(instance) : null };
  } catch (e) {
    return { state: "close", error: (e as Error).message.slice(0, 200) };
  }
}

/** Desliga o número do salão (o WhatsApp do celular continua normal). */
export async function disconnectQr(): Promise<QrResult> {
  const { supabase, membership } = await requireOwner();
  const instance = instanceFor(membership.salon.id);
  if (evolutionEnv()) await dropQr(instance).catch(() => null);
  const { error } = await supabase.rpc("remove_salon_whatsapp", { p_salon: membership.salon.id });
  revalidatePath("/painel/automacoes");
  return error ? { state: "close", error: clean(error.message) } : { state: "close" };
}
