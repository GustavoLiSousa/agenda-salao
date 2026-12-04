import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import { Card, Notice, PageHeader } from "@/components/ui";
import { fmtDateTime, type AppError } from "@/lib/admin";
import { requireAdmin } from "@/lib/session";
import type { Ticket, TicketMessage } from "@/lib/support";

export const metadata = { title: "Relatório para correção | Administração" };

const OPEN_PROBLEM = ["aberto", "em_andamento"];
const OPEN_IDEA = ["aberto", "em_avaliacao", "planejada"];

/**
 * Junta num texto só as falhas abertas, os problemas em aberto e as sugestões
 * em avaliação, no formato certo para colar numa conversa com o Claude e
 * pedir as correções.
 */
export default async function AdminRelatorio() {
  const { supabase } = await requireAdmin();
  const [errors, tickets] = await Promise.all([
    supabase.from("app_errors").select("*").is("resolved_at", null).order("occurrences", { ascending: false }).limit(60).returns<AppError[]>(),
    supabase
      .from("support_tickets")
      .select("*")
      .in("status", [...new Set([...OPEN_PROBLEM, ...OPEN_IDEA])])
      .order("created_at", { ascending: true })
      .limit(80)
      .returns<Ticket[]>(),
  ]);
  const list = (tickets.data ?? []).filter((t) => (t.kind === "ideia" ? OPEN_IDEA : OPEN_PROBLEM).includes(t.status));
  const ids = list.map((t) => t.id);
  const { data: msgs } = ids.length
    ? await supabase
        .from("support_messages")
        .select("*")
        .in("ticket_id", ids)
        .neq("author", "sistema")
        .order("created_at")
        .returns<TicketMessage[]>()
    : { data: [] as TicketMessage[] };
  const byTicket = new Map<number, TicketMessage[]>();
  for (const m of msgs ?? []) byTicket.set(m.ticket_id, [...(byTicket.get(m.ticket_id) ?? []), m]);

  const problems = list.filter((t) => t.kind === "problema");
  const ideas = list.filter((t) => t.kind === "ideia");
  const errs = errors.data ?? [];
  const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

  const lines: string[] = [
    "# Agenda Inteligente · relatório para correção",
    `Gerado em ${fmtDateTime(new Date().toISOString())}. ${errs.length} falha(s) aberta(s), ${problems.length} problema(s) relatado(s), ${ideas.length} sugestão(ões).`,
    "Corrija as falhas e os problemas abaixo; para as sugestões, diga se vale fazer e como.",
    "",
    "## Falhas registradas pelo sistema",
  ];
  if (!errs.length) lines.push("Nenhuma falha aberta.");
  errs.forEach((e, i) => {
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
      for (const m of byTicket.get(t.id) ?? []) lines.push(`   - ${m.author === "admin" ? "suporte" : "usuário"}: ${oneLine(m.body).slice(0, 600)}`);
    });
  };
  ticketBlock("## Problemas relatados pelos usuários", problems);
  ticketBlock("## Sugestões", ideas);
  const text = lines.join("\n");
  const failed = errors.error ?? tickets.error;

  return (
    <main className="flex flex-col gap-4">
      <PageHeader
        title="Relatório para correção"
        subtitle="Falhas abertas, problemas e sugestões num texto só. Copie e cole na conversa com o Claude para pedir as correções."
        actions={
          <Link href="/admin" className="text-sm text-brand-700 dark:text-brand-300">
            ‹ Resumo
          </Link>
        }
      />
      {failed && <Notice kind="error">Não consegui carregar tudo: {failed.message}</Notice>}
      <p className="text-xs text-stone-500">
        O relatório não leva e-mail nem telefone de ninguém, só o papel (proprietário, profissional, cliente) e o salão.
      </p>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={text} label="Copiar relatório" />
        <a
          download={`relatorio-correcao-${new Date().toISOString().slice(0, 10)}.md`}
          href={`data:text/markdown;charset=utf-8,${encodeURIComponent(text)}`}
          className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-stone-800"
        >
          Baixar arquivo
        </a>
      </div>
      <Card className="p-0">
        <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap break-words p-4 text-xs leading-relaxed">{text}</pre>
      </Card>
    </main>
  );
}
