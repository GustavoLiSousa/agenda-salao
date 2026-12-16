"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isValidPoint, type Point } from "@/lib/geo";
import { parseIntOrNull } from "@/lib/parse";
import { requireSalon } from "@/lib/session";
import { uploadImage } from "@/lib/upload";
import { parseHex } from "@/lib/brand";
import { parseExtras } from "@/lib/amenities";

export async function saveSettings(formData: FormData) {
  const { supabase, membership } = await requireSalon();
  const fail = (m: string): never => redirect(`/painel/configuracoes?erro=${encodeURIComponent(m)}`);
  if (membership.role !== "owner") fail("Só o dono pode mudar as configurações.");

  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 2) fail("Informe o nome do salão.");
  let whatsapp = String(formData.get("whatsapp") ?? "").replace(/\D/g, "");
  if (whatsapp && !whatsapp.startsWith("55")) whatsapp = `55${whatsapp}`;
  if (whatsapp && (whatsapp.length < 12 || whatsapp.length > 13)) fail("WhatsApp inválido.");

  const cancel = parseIntOrNull(formData.get("cancel_min_hours")) ?? 2;
  const inactive = parseIntOrNull(formData.get("inactive_after_days")) ?? 30;
  const loyalty = parseIntOrNull(formData.get("loyalty_visits"));
  if (loyalty !== null && (loyalty < 2 || loyalty > 50)) fail("O cartão fidelidade deve ter entre 2 e 50 visitas.");

  const images: { logo_url?: string | null; cover_url?: string | null } = {};
  try {
    const logo = await uploadImage(supabase, membership.salon.id, formData.get("logo"), "salao");
    const cover = await uploadImage(supabase, membership.salon.id, formData.get("cover"), "salao");
    if (logo) images.logo_url = logo;
    else if (formData.get("remove_logo") === "on") images.logo_url = null;
    if (cover) images.cover_url = cover;
    else if (formData.get("remove_cover") === "on") images.cover_url = null;
  } catch (e) {
    fail((e as Error).message);
  }

  // Marca própria (só vem no formulário quando o plano libera)
  const brand: Record<string, unknown> = {};
  if (formData.get("brand_section")) {
    const use = formData.get("use_brand_color") === "on";
    brand.brand_color = use ? parseHex(formData.get("brand_color")) : null;
    brand.brand_color_2 = use ? parseHex(formData.get("brand_color_2")) : null;
    brand.hide_platform_brand = formData.get("hide_platform_brand") === "on";
    brand.welcome_text = String(formData.get("welcome_text") ?? "").trim().slice(0, 200) || null;
    if (formData.has("custom_domain")) {
      const domain = String(formData.get("custom_domain") ?? "")
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/\/.*$/, "");
      if (domain && !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(domain))
        fail("Endereço inválido. Ex.: agendar.seusalao.com.br");
      brand.custom_domain = domain || null;
    }
  }

  const { error } = await supabase
    .from("salons")
    .update({
      ...brand,
      ...images,
      name,
      whatsapp: whatsapp || null,
      address: String(formData.get("address") ?? "").trim() || null,
      instagram: String(formData.get("instagram") ?? "").trim().replace(/^@/, "") || null,
      cancel_min_hours: Math.max(0, cancel),
      inactive_after_days: Math.max(1, inactive),
      loyalty_visits: loyalty,
      loyalty_reward: String(formData.get("loyalty_reward") ?? "").trim() || null,
    })
    .eq("id", membership.salon.id);
  if (error) fail(error.message);

  // Comodidades e pagamento (separado: se o SQL ainda não rodou, o resto já foi salvo)
  const { error: extrasError } = await supabase.from("salons").update(parseExtras(formData)).eq("id", membership.salon.id);
  if (extrasError) {
    revalidatePath("/painel", "layout");
    fail(
      /amenities|parking|payment_methods|column/i.test(extrasError.message)
        ? "Os outros ajustes foram salvos, mas comodidades e pagamento ainda não: falta rodar a atualização do banco (comodidades_e_pagamentos.sql)."
        : `Os outros ajustes foram salvos, mas comodidades e pagamento não: ${extrasError.message}`,
    );
  }

  // Agendar sem login (separado: se o SQL ainda não rodou, o resto já foi salvo)
  if (formData.get("guest_section")) {
    const max = Math.min(3, Math.max(1, parseIntOrNull(formData.get("guest_max_open")) ?? 2));
    const { error: guestError } = await supabase
      .from("salons")
      .update({ guest_booking: formData.get("guest_booking") === "1", guest_max_open: max })
      .eq("id", membership.salon.id);
    if (guestError) {
      revalidatePath("/painel", "layout");
      fail(
        /guest_|column/i.test(guestError.message)
          ? "Os outros ajustes foram salvos, mas o agendamento sem cadastro ainda não: falta rodar a atualização do banco (agendar_sem_login.sql)."
          : `Os outros ajustes foram salvos, mas o agendamento sem cadastro não: ${guestError.message}`,
      );
    }
  }

  // Agendar para mais alguém (separado: se o SQL ainda não rodou, o resto já foi salvo)
  if (formData.get("party_section")) {
    const partyMax = Math.min(3, Math.max(0, parseIntOrNull(formData.get("party_max")) ?? 3));
    const { error: partyError } = await supabase.from("salons").update({ party_max: partyMax }).eq("id", membership.salon.id);
    if (partyError) {
      revalidatePath("/painel", "layout");
      fail(
        /party_|column/i.test(partyError.message)
          ? "Os outros ajustes foram salvos, mas \"Agendar para mais alguém\" ainda não: falta rodar a atualização do banco (agendar_mais_alguem.sql)."
          : `Os outros ajustes foram salvos, mas "Agendar para mais alguém" não: ${partyError.message}`,
      );
    }
  }

  // Ponto no mapa (só mexe se o dono mudou nesta tela)
  if (formData.get("location_changed") === "1") {
    const lat = Number(formData.get("latitude"));
    const lng = Number(formData.get("longitude"));
    const point = { lat, lng };
    const clear = !String(formData.get("latitude") ?? "").trim();
    if (!clear && !isValidPoint(point)) fail("Localização inválida. Marque de novo.");
    const { error: locError } = await supabase
      .from("salons")
      .update(clear ? { latitude: null, longitude: null } : { latitude: lat, longitude: lng })
      .eq("id", membership.salon.id);
    if (locError) {
      revalidatePath("/painel", "layout");
      fail(
        /latitude|longitude|column/i.test(locError.message)
          ? "Os outros ajustes foram salvos, mas a localização ainda não: falta rodar a atualização do banco (localizacao_saloes.sql)."
          : `Os outros ajustes foram salvos, mas a localização não: ${locError.message}`,
      );
    }
  }

  revalidatePath("/painel", "layout");
  redirect("/painel/configuracoes?ok=1");
}

/** Acha o endereço no mapa (OpenStreetMap). O dono confere antes de salvar. */
export async function findAddressOnMap(
  address: string,
): Promise<{ ok: true; point: Point; label: string } | { ok: false; error: string }> {
  const { membership } = await requireSalon();
  if (membership.role !== "owner") return { ok: false, error: "Só o dono pode mudar a localização." };
  const q = address.trim().slice(0, 200);
  if (q.length < 5) return { ok: false, error: "Escreva o endereço com rua, número, bairro e cidade." };
  const notFound = {
    ok: false as const,
    error: "Não achamos esse endereço no mapa. Coloque bairro e cidade, ou use o botão do GPS estando no salão.",
  };
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.search = new URLSearchParams({
      q,
      format: "jsonv2",
      countrycodes: "br",
      limit: "1",
      "accept-language": "pt-BR",
    }).toString();
    const res = await fetch(url, {
      headers: { "User-Agent": "AgendaSalao/1.0 (agenda de saloes)", Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return notFound;
    const [hit] = (await res.json()) as { lat: string; lon: string; display_name: string }[];
    const point = { lat: Number(hit?.lat), lng: Number(hit?.lon) };
    if (!hit || !isValidPoint(point)) return notFound;
    return { ok: true, point, label: hit.display_name };
  } catch {
    return { ok: false, error: "O mapa não respondeu agora. Tente de novo em instantes ou use o botão do GPS." };
  }
}
