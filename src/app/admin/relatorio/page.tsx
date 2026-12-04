import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import { Card, Notice, PageHeader } from "@/components/ui";
import { type AppError } from "@/lib/admin";
import { buildFixReport, OPEN_IDEA, OPEN_PROBLEM } from "@/lib/fix-report";
import { requireAdmin } from "@/lib/session";
import type { Ticket, TicketMessage } from "@/lib/support";
import { AlertTest } from "./alert-test";

export const metadata = { title: "Relatório para correção | Administração" };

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
  const ids = (tickets.data ?? []).map((t) => t.id);
  const { data: msgs } = ids.length
    ? await supabase
        .from("support_messages")
        .select("*")
        .in("ticket_id", ids)
        .neq("author", "sistema")
        .order("created_at")
        .returns<TicketMessage[]>()
    : { data: [] as TicketMessage[] };
  const { text } = buildFixReport({ errors: errors.data ?? [], tickets: tickets.data ?? [], messages: msgs ?? [] });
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
        Ele também chega todo dia às 7h no e-mail do administrador, quando o e-mail de alertas está configurado.
      </p>
      <AlertTest />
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
