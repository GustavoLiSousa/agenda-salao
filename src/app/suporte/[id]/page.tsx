import { notFound } from "next/navigation";
import { Badge, Card, Notice, PageHeader } from "@/components/ui";
import { FeedbackForm, ReplyForm } from "@/components/support-forms";
import { SupportThread } from "@/components/support-thread";
import { TONE_CLASS, fmtWhen, statusOf, supportError, type Ticket, type TicketMessage } from "@/lib/support";
import { replyTicket, sendFeedback } from "../actions";
import { requireSupportUser } from "../session";

export const metadata = { title: "Chamado | Suporte" };

export default async function Chamado({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ enviado?: string }>;
}) {
  const [{ id: raw }, { enviado }] = await Promise.all([params, searchParams]);
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const { supabase, user } = await requireSupportUser(`/suporte/${id}`);

  const [{ data: ticket, error }, { data: msgs }] = await Promise.all([
    supabase.from("support_tickets").select("*").eq("id", id).eq("user_id", user.id).maybeSingle<Ticket>(),
    supabase.from("support_messages").select("*").eq("ticket_id", id).order("created_at").returns<TicketMessage[]>(),
  ]);
  if (error) {
    return (
      <main className="flex flex-col gap-4">
        <PageHeader back={{ href: "/suporte", label: "Suporte e ideias" }} title="Chamado" />
        <Notice kind="error">{supportError(error.message)}</Notice>
      </main>
    );
  }
  if (!ticket) notFound();
  // abriu a conversa: a resposta deixa de ser "nova"
  if (ticket.last_author === "admin" && new Date(ticket.last_message_at) > new Date(ticket.user_seen_at)) {
    await supabase.rpc("support_mark_seen", { p_ticket: id });
  }

  const st = statusOf(ticket.status);
  const problem = ticket.kind === "problema";
  const closedIdea = !problem && ["feita", "recusada"].includes(ticket.status);
  return (
    <main className="flex flex-col gap-4">
      <PageHeader
        back={{ href: "/suporte", label: "Suporte e ideias" }}
        title={<span className="break-words">{ticket.title}</span>}
        subtitle={`${problem ? "Chamado" : "Ideia"} #${ticket.id} · aberto em ${fmtWhen(ticket.created_at)}`}
        actions={<Badge className={TONE_CLASS[st.tone]}>{st.label}</Badge>}
      />
      {enviado && (
        <Notice kind="success">
          {problem
            ? "Chamado aberto! O suporte foi avisado. Quando ele responder, aparece aqui e no seu painel."
            : "Ideia enviada! Obrigado. Você acompanha a avaliação por aqui."}
        </Notice>
      )}

      {problem && (ticket.status === "corrigido" || ticket.status === "fechado") && (
        <Card className="border-violet-200 dark:border-violet-900">
          <FeedbackForm action={sendFeedback} id={ticket.id} asked={ticket.status === "corrigido"} />
        </Card>
      )}
      {problem && ticket.status === "resolvido" && (
        <Notice kind="success">
          Você confirmou que foi resolvido{ticket.rating ? ` e deu nota ${ticket.rating} de 5` : ""}. Obrigado pelo retorno!
        </Notice>
      )}

      <Card>
        <SupportThread messages={msgs ?? []} viewer="usuario" />
      </Card>

      <Card>
        {closedIdea ? (
          <p className="text-sm text-stone-500">Essa ideia já foi avaliada. Se quiser, mande uma nova pelo Suporte e ideias.</p>
        ) : (
          <ReplyForm
            action={replyTicket}
            id={ticket.id}
            placeholder={
              problem && ["resolvido", "fechado", "corrigido"].includes(ticket.status)
                ? "Voltou a acontecer? Escreva aqui e o chamado é reaberto."
                : "Escreva para o suporte (mais detalhes, uma dúvida...)"
            }
          />
        )}
      </Card>
    </main>
  );
}
