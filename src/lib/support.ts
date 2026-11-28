/** Chamados de suporte e ideias: tipos, nomes das situações e cores. */

import type { SupabaseClient } from "@supabase/supabase-js";

export type TicketKind = "problema" | "ideia";

export type Ticket = {
  id: number;
  kind: TicketKind;
  user_id: string;
  author_name: string | null;
  author_email: string | null;
  author_role: string | null;
  salon_id: string | null;
  salon_name: string | null;
  page: string | null;
  title: string;
  status: string;
  rating: number | null;
  last_author: "usuario" | "admin";
  last_message_at: string;
  user_seen_at: string;
  admin_seen_at: string | null;
  created_at: string;
  closed_at: string | null;
};

export type TicketMessage = {
  id: number;
  ticket_id: number;
  author: "usuario" | "admin" | "sistema";
  author_name: string | null;
  body: string;
  created_at: string;
};

type Tone = "red" | "amber" | "green" | "stone" | "sky" | "violet";

export const STATUS: Record<string, { label: string; tone: Tone }> = {
  aberto: { label: "Aguardando o suporte", tone: "amber" },
  em_andamento: { label: "Em análise", tone: "sky" },
  corrigido: { label: "Corrigido: confirme", tone: "violet" },
  resolvido: { label: "Resolvido", tone: "green" },
  fechado: { label: "Encerrado", tone: "stone" },
  em_avaliacao: { label: "Em avaliação", tone: "sky" },
  planejada: { label: "Nos planos", tone: "violet" },
  feita: { label: "Já está no sistema", tone: "green" },
  recusada: { label: "Não vai entrar agora", tone: "stone" },
};

/** Na tela do administrador "aberto" quer dizer outra coisa: é ele quem precisa agir. */
export const ADMIN_STATUS_LABEL: Record<string, string> = { aberto: "Novo", em_andamento: "Em análise" };

export const TONE_CLASS: Record<Tone, string> = {
  red: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  green: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  stone: "bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
  sky: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  violet: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
};

export const statusOf = (s: string) => STATUS[s] ?? { label: s, tone: "stone" as Tone };

/** Situações que o administrador pode escolher, por tipo. */
export const ADMIN_CHOICES: Record<TicketKind, { value: string; label: string }[]> = {
  problema: [
    { value: "aberto", label: "Novo / reaberto" },
    { value: "em_andamento", label: "Em análise" },
    { value: "corrigido", label: "Corrigido (pedir confirmação)" },
    { value: "fechado", label: "Encerrar" },
  ],
  ideia: [
    { value: "aberto", label: "Nova" },
    { value: "em_avaliacao", label: "Em avaliação" },
    { value: "planejada", label: "Nos planos" },
    { value: "feita", label: "Já está no sistema" },
    { value: "recusada", label: "Não vai entrar agora" },
  ],
};

export const CLOSED = ["resolvido", "fechado", "feita", "recusada"];

/** O suporte respondeu e a pessoa ainda não viu. */
export const unreadForUser = (t: Ticket) =>
  t.last_author === "admin" && new Date(t.last_message_at) > new Date(t.user_seen_at);

/** A pessoa escreveu e o suporte ainda não respondeu. */
export const waitingAdmin = (t: Ticket) => t.last_author === "usuario" && !CLOSED.includes(t.status);

/** Contagens para os avisos. Se o banco ainda não tem o suporte, devolve zero. */
export async function supportCounts(supabase: SupabaseClient) {
  try {
    const { data, error } = await supabase.rpc("support_counts");
    const row = (Array.isArray(data) ? data[0] : data) as { unread?: number; pending_admin?: number } | null;
    if (error || !row) return { unread: 0, pendingAdmin: 0 };
    return { unread: row.unread ?? 0, pendingAdmin: row.pending_admin ?? 0 };
  } catch {
    return { unread: 0, pendingAdmin: 0 };
  }
}

/** Mensagem amigável quando o banco ainda não tem as tabelas do suporte. */
export function supportError(message: string) {
  return /support_|does not exist|schema cache|Could not find/i.test(message)
    ? "O suporte ainda não foi ativado no banco de dados. Avise o administrador."
    : message;
}

export const fmtWhen = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(iso));
