// Comodidades e formas de pagamento do salão (informativo para o cliente).
// As chaves ficam gravadas em salons.amenities / salons.payment_methods.

export const AMENITIES = [
  { key: "wifi", label: "Wi-Fi grátis", icon: "📶" },
  { key: "acessivel", label: "Acessível para PCD", icon: "♿" },
  { key: "criancas", label: "Atende crianças", icon: "🧒" },
  { key: "ar", label: "Ar-condicionado", icon: "❄️" },
  { key: "cafe", label: "Café e água", icon: "☕" },
  { key: "pets", label: "Aceita pets", icon: "🐾" },
] as const;

export const PARKING = [
  { key: "", label: "Não informar" },
  { key: "nao", label: "Não tem" },
  { key: "gratis", label: "Grátis" },
  { key: "pago", label: "Pago" },
] as const;

export const PAYMENT_METHODS = [
  { key: "pix", label: "PIX", icon: "⚡" },
  { key: "dinheiro", label: "Dinheiro", icon: "💵" },
  { key: "debito", label: "Cartão de débito", icon: "💳" },
  { key: "credito", label: "Cartão de crédito", icon: "💳" },
  { key: "parcelado", label: "Crédito parcelado", icon: "🗓️" },
  { key: "vale", label: "Vale-refeição/benefício", icon: "🎟️" },
] as const;

export type SalonExtras = {
  amenities?: string[] | null;
  parking?: string | null;
  parking_note?: string | null;
  payment_methods?: string[] | null;
  amenities_note?: string | null;
};

export type InfoItem = { key: string; label: string; icon: string };

/** Comodidades marcadas, com o estacionamento no meio, prontas para mostrar. */
export function amenityItems(s: SalonExtras): InfoItem[] {
  const set = new Set(s.amenities ?? []);
  const items: InfoItem[] = AMENITIES.filter((a) => set.has(a.key)).map((a) => ({ ...a }));
  if (s.parking === "gratis") items.push({ key: "parking", label: "Estacionamento grátis", icon: "🅿️" });
  if (s.parking === "pago")
    items.push({
      key: "parking",
      label: `Estacionamento pago${s.parking_note ? ` (${s.parking_note})` : ""}`,
      icon: "🅿️",
    });
  if (s.parking === "nao") items.push({ key: "parking", label: "Sem estacionamento próprio", icon: "🚗" });
  return items;
}

export function paymentItems(s: SalonExtras): InfoItem[] {
  const set = new Set(s.payment_methods ?? []);
  return PAYMENT_METHODS.filter((p) => set.has(p.key)).map((p) => ({ ...p }));
}

/** "PIX, débito e crédito" (rótulos curtos, para uma linha). */
export function paymentLine(s: SalonExtras): string | null {
  const short: Record<string, string> = {
    pix: "PIX",
    dinheiro: "dinheiro",
    debito: "débito",
    credito: "crédito",
    parcelado: "crédito parcelado",
    vale: "vale-benefício",
  };
  const list = PAYMENT_METHODS.filter((p) => (s.payment_methods ?? []).includes(p.key)).map((p) => short[p.key]);
  if (!list.length) return null;
  return list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} e ${list[list.length - 1]}`;
}

/** Texto para o assistente com IA saber responder. */
export function extrasForPrompt(s: SalonExtras): string {
  const parts: string[] = [];
  const am = amenityItems(s).map((i) => i.label);
  if (am.length) parts.push(`Comodidades do salão: ${am.join("; ")}.`);
  else if (!s.parking) parts.push("O salão não informou comodidades (Wi-Fi, estacionamento etc.): se perguntarem, diga que não tem essa informação e sugira o WhatsApp do salão.");
  const pay = paymentLine(s);
  if (pay) parts.push(`Formas de pagamento aceitas no salão: ${pay}.`);
  if (s.amenities_note) parts.push(`Observação do salão: ${s.amenities_note}`);
  return parts.length ? `\n${parts.join("\n")}` : "";
}

/** Lê o formulário de Ajustes. */
export function parseExtras(formData: FormData) {
  const pick = (name: string, allowed: readonly { key: string }[]) => {
    const ok = new Set(allowed.map((a) => a.key));
    return [...new Set(formData.getAll(name).map(String))].filter((k) => ok.has(k));
  };
  const parking = String(formData.get("parking") ?? "");
  return {
    amenities: pick("amenities", AMENITIES),
    parking: ["nao", "gratis", "pago"].includes(parking) ? parking : null,
    parking_note: parking === "pago" ? String(formData.get("parking_note") ?? "").trim().slice(0, 60) || null : null,
    payment_methods: pick("payment_methods", PAYMENT_METHODS),
    amenities_note: String(formData.get("amenities_note") ?? "").trim().slice(0, 200) || null,
  };
}
