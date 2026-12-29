/** Licença do salão na Agenda Inteligente (o que o salão paga pelo programa). */

export const LICENSE_STATUS = {
  teste: "Em teste",
  ativa: "Ativa",
  suspensa: "Suspensa",
  cancelada: "Cancelada",
} as const;

export type LicenseStatus = keyof typeof LICENSE_STATUS;

export const CYCLES = {
  mensal: "Mensal",
  trimestral: "Trimestral",
  semestral: "Semestral",
  anual: "Anual",
} as const;

/** Hoje (data) no horário de Brasília, no formato AAAA-MM-DD. */
export function todayBR() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

/** Dias até o vencimento (negativo = atrasado). */
export function daysUntil(date: string, today = todayBR()) {
  return Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
}

/** Situação do pagamento, para mostrar ao administrador. */
export function paymentSituation(l: { status: string | null; next_due: string | null }, today = todayBR()) {
  if (l.status === "cancelada") return { key: "cancelada", label: "Cancelada", tone: "stone" } as const;
  if (l.status === "suspensa") return { key: "suspensa", label: "Suspensa", tone: "red" } as const;
  if (!l.next_due) return { key: "sem-data", label: "Sem vencimento", tone: "stone" } as const;
  const d = daysUntil(l.next_due, today);
  if (d < 0) return { key: "atrasado", label: `Atrasado ${-d} dia${d === -1 ? "" : "s"}`, tone: "red" } as const;
  if (d === 0) return { key: "vence-hoje", label: "Vence hoje", tone: "amber" } as const;
  if (d <= 7) return { key: "vence-logo", label: `Vence em ${d} dia${d === 1 ? "" : "s"}`, tone: "amber" } as const;
  return {
    key: l.status === "teste" ? "teste" : "em-dia",
    label: l.status === "teste" ? "Em teste" : "Em dia",
    tone: "green",
  } as const;
}

/** Aviso para o dono do salão quando a licença está vencendo, vencida ou suspensa. */
export function licenseAlert(l: { status: string; next_due: string | null } | null, today = todayBR()) {
  if (!l || l.status === "cancelada") return null;
  if (l.status === "suspensa")
    return { kind: "error", text: "A licença da Agenda Inteligente deste salão está suspensa. Fale com o suporte para regularizar." } as const;
  if (!l.next_due) return null;
  const d = daysUntil(l.next_due, today);
  const when = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(
    new Date(`${l.next_due}T12:00:00Z`),
  );
  const what = l.status === "teste" ? "O período de teste da Agenda Inteligente" : "A licença da Agenda Inteligente";
  if (d < 0) return { kind: "error", text: `${what} venceu em ${when}. Fale com o suporte para continuar usando sem interrupção.` } as const;
  if (d <= 5) return { kind: "warn", text: `${what} vence ${d === 0 ? "hoje" : `em ${d} dia${d === 1 ? "" : "s"} (${when})`}.` } as const;
  return null;
}

/** Mensagem pronta que o dono manda ao administrador pelo botão da faixa. */
export function licenseContactMessage(salonName: string, l: { status: string; next_due: string | null }, today = todayBR()) {
  const what = l.status === "teste" ? "o período de teste" : "a licença";
  if (l.status === "suspensa") return `Olá! Sou do salão "${salonName}". Quero regularizar a licença da Agenda Inteligente, que está suspensa.`;
  const [y, m, d] = (l.next_due ?? "").split("-");
  const when = y ? ` (${l.next_due! < today ? "venceu" : "vence"} em ${d}/${m}/${y})` : "";
  return `Olá! Sou do salão "${salonName}". Quero falar sobre ${what} da Agenda Inteligente${when}.`;
}
