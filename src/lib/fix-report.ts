import { fmtDateTime, type AppError } from "@/lib/admin";
import type { Ticket, TicketMessage } from "@/lib/support";

export const OPEN_PROBLEM = ["aberto", "em_andamento"];
export const OPEN_IDEA = ["aberto", "em_avaliacao", "planejada"];

export type FixReportData = { errors: AppError[]; tickets: Ticket[]; messages: TicketMessage[] };

/**
 * Texto do "relatório para correção": falhas abertas, problemas e sugestões,
 * pronto para colar na conversa com o Claude. Não leva e-mail nem telefone.
 */
export function buildFixReport({ errors, tickets, messages }: FixReportData) {
  const list = tickets.filter((t) => (t.kind === "ideia" ? OPEN_IDEA : OPEN_PROBLEM).includes(t.status));
  const byTicket = new Map<number, TicketMessage[]>();
  for (const m of messages) byTicket.set(m.ticket_id, [...(byTicket.get(m.ticket_id) ?? []), m]);
  const problems = list.filter((t) => t.kind === "problema");
  const ideas = list.filter((t) => t.kind === "ideia");
  const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

  const lines: string[] = [
    "# Agenda Inteligente · relatório para correção",
    `Gerado em ${fmtDateTime(new Date().toISOString())}. ${errors.length} falha(s) aberta(s), ${problems.length} problema(s) relatado(s), ${ideas.length} sugestão(ões).`,
    "Corrija as falhas e os problemas abaixo; para as sugestões, diga se vale fazer e como.",
    "",
    "## Falhas registradas pelo sistema",
  ];
  if (!errors.length) lines.push("Nenhuma falha aberta.");
  errors.forEach((e, i) => {
    lines.push(
      `${i + 1}. [${e.source}] ${oneLine(e.message)}`,
      `   - página: ${e.path ?? "—"} · ${e.occurrences}× · primeira ${fmtDateTime(e.first_seen)} · última ${fmtDateTime(e.last_seen)}${e.digest ? ` · código ${e.digest}` : ""}`,
    );
    const stack = typeof e.details?.stack === "string" ? e.details.stack : "";
    if (stack) lines.push("   - trecho do erro:", ...stack.split("\n").slice(0, 4).map((l) => `     ${l.trim()}`));
  });
  const ticketBlock = (title: string, items: Ticket[]) => {
    lines.push("", title);
    if (!items.length) lines.push("Nenhum em aberto.");
    items.forEach((t, i) => {
      lines.push(
        `${i + 1}. ${oneLine(t.title)} (#${t.id}, ${t.status.replace("_", " ")})`,
        `   - quem: ${t.author_role ?? "—"}${t.salon_name ? ` do ${t.salon_name}` : ""} · tela: ${t.page ?? "—"} · aberto em ${fmtDateTime(t.created_at)}`,
      );
      for (const m of byTicket.get(t.id) ?? [])
        lines.push(`   - ${m.author === "admin" ? "suporte" : "usuário"}: ${oneLine(m.body).slice(0, 600)}`);
    });
  };
  ticketBlock("## Problemas relatados pelos usuários", problems);
  ticketBlock("## Sugestões", ideas);
  return { text: lines.join("\n"), errors: errors.length, problems: problems.length, ideas: ideas.length };
}
