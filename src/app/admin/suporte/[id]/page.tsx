import { notFound } from "next/navigation";
import { Badge, Card, Notice, PageHeader } from "@/components/ui";
import { ReplyForm } from "@/components/support-forms";
import { SupportThread } from "@/components/support-thread";
import {
  ADMIN_CHOICES,
  ADMIN_STATUS_LABEL,
  TONE_CLASS,
  fmtWhen,
  statusOf,
  supportError,
  type Ticket,
  type TicketMessage,
} from "@/lib/support";
import { requireAdmin } from "@/lib/session";
import { adminReply, adminSetStatus } from "../actions";
import { StatusForm } from "../status-form";

export const metadata = { title: "Chamado | Administração" };

export default async function AdminChamado({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const { supabase } = await requireAdmin();
  const [{ data: ticket, error }, { data: msgs }] = await Promise.all([
    supabase.from("support_tickets").select("*").eq("id", id).maybeSingle<Ticket>(),
    supabase.from("support_messages").select("*").eq("ticket_id", id).order("created_at").returns<TicketMessage[]>(),
  ]);
  const back = { href: `/admin/suporte?tipo=${ticket?.kind ?? "problema"}`, label: "Suporte" };
  if (error) {
    return (
      <main className="flex flex-col gap-4">
        <PageHeader back={back} title="Chamado" />
        <Notice kind="error">{supportError(error.message)}</Notice>
      </main>
    );
  }
  if (!ticket) notFound();
  if (!ticket.admin_seen_at || new Date(ticket.last_message_at) > new Date(ticket.admin_seen_at)) {
    await supabase.rpc("support_mark_seen", { p_ticket: id });
  }
  const st = statusOf(ticket.status);
  const problem = ticket.kind === "problema";

  return (
    <main className="flex flex-col gap-4">
      <PageHeader
        back={back}
        title={<span className="break-words">{ticket.title}</span>}
        subtitle={`${problem ? "Chamado" : "Ideia"} #${ticket.id} · aberto em ${fmtWhen(ticket.created_at)}`}
        actions={<Badge className={TONE_CLASS[st.tone]}>{ADMIN_STATUS_LABEL[ticket.status] ?? st.label}</Badge>}
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <SupportThread messages={msgs ?? []} viewer="admin" />
          </Card>
          <Card>
            <ReplyForm action={adminReply} id={ticket.id} placeholder="Responder para quem abriu..." />
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Card className="flex flex-col gap-1 text-sm">
            <p className="font-semibold">Quem abriu</p>
            <p className="break-words">{ticket.author_name ?? "Sem nome"}</p>
            {ticket.author_email && <p className="break-all text-stone-500">{ticket.author_email}</p>}
            {ticket.author_role && <p className="text-stone-500">{ticket.author_role}</p>}
            {ticket.salon_name && <p className="break-words text-stone-500">Salão: {ticket.salon_name}</p>}
            {ticket.page && <p className="break-all text-stone-500">Página: {ticket.page}</p>}
            {ticket.rating && <p className="text-amber-600">Nota do atendimento: {"★".repeat(ticket.rating)}</p>}
          </Card>
          <Card>
            <StatusForm action={adminSetStatus} id={ticket.id} current={ticket.status} choices={ADMIN_CHOICES[ticket.kind]} />
            {problem && (
              <p className="mt-2 text-xs text-stone-500">
                Em &quot;Corrigido&quot;, quem abriu recebe o pedido para confirmar se resolveu.
              </p>
            )}
          </Card>
        </div>
      </div>
    </main>
  );
}
