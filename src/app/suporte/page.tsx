import Link from "next/link";
import { Badge, Card, LinkButton, Notice, PageHeader } from "@/components/ui";
import { TONE_CLASS, fmtWhen, statusOf, supportError, unreadForUser, type Ticket } from "@/lib/support";
import { whatsappLink } from "@/lib/format";
import { requireSupportUser, supportAccess } from "./session";

export default async function SuportePage() {
  const { supabase, user, membership } = await requireSupportUser();
  const access = await supportAccess(membership?.salon.id);
  const priorityPhone = (process.env.NEXT_PUBLIC_SALES_WHATSAPP ?? "").trim();
  const { data, error } = await supabase
    .from("support_tickets")
    .select("*")
    .eq("user_id", user.id)
    .order("last_message_at", { ascending: false })
    .limit(100)
    .returns<Ticket[]>();
  const list = data ?? [];
  const problems = list.filter((t) => t.kind === "problema");
  const ideas = list.filter((t) => t.kind === "ideia");

  return (
    <main className="flex flex-col gap-5">
      <PageHeader
        title="Suporte e ideias"
        subtitle="Relate um problema para o suporte da Agenda Inteligente ou mande uma ideia para melhorar o sistema. A resposta aparece aqui."
      />
      <div className="grid gap-3 sm:grid-cols-2">
        {/* fora do plano: o dono vê o cadeado; a equipe nem vê o cartão */}
        {(access.tickets || access.priority || membership?.role === "owner") && (
        <Card className="flex flex-col gap-2">
          <p className="text-2xl" aria-hidden>
            🛠️
          </p>
          <h2 className="font-display text-lg font-semibold">Algo não funcionou?</h2>
          {access.tickets ? (
            <>
              <p className="text-sm text-stone-500">Abra um chamado. O suporte responde aqui e você confirma quando estiver resolvido.</p>
              <LinkButton href="/suporte/novo?tipo=problema" className="mt-1">
                Relatar um problema
              </LinkButton>
            </>
          ) : (
            <p className="text-sm text-stone-500">
              🔒 Suporte por chamado não está no plano do seu salão.{" "}
              <Link href="/planos" className="font-semibold underline">
                Ver os planos
              </Link>
            </p>
          )}
          {access.priority && priorityPhone && (
            <a
              href={whatsappLink(priorityPhone, `Olá! Sou do salão ${membership?.salon.name ?? ""} e preciso de suporte.`)}
              target="_blank"
              rel="noreferrer"
              className="mt-1 rounded-xl bg-green-600 px-4 py-2 text-center text-sm font-semibold text-white"
            >
              ⭐ Suporte prioritário no WhatsApp
            </a>
          )}
        </Card>
        )}
        <Card className="flex flex-col gap-2">
          <p className="text-2xl" aria-hidden>
            💡
          </p>
          <h2 className="font-display text-lg font-semibold">Tem uma ideia?</h2>
          <p className="text-sm text-stone-500">Conte o que faria diferença no seu dia a dia. Toda ideia é lida e avaliada.</p>
          <LinkButton href="/suporte/novo?tipo=ideia" variant="secondary" className="mt-1">
            Enviar uma ideia
          </LinkButton>
        </Card>
      </div>

      {error && <Notice kind="error">{supportError(error.message)}</Notice>}

      <TicketList title="Meus chamados" empty="Você ainda não abriu nenhum chamado." items={problems} />
      <TicketList title="Minhas ideias" empty="Você ainda não mandou nenhuma ideia." items={ideas} />
    </main>
  );
}

function TicketList({ title, empty, items }: { title: string; empty: string; items: Ticket[] }) {
  return (
    <Card className="p-0">
      <h2 className="border-b border-stone-100 px-4 py-3 font-display text-lg font-semibold dark:border-stone-800">{title}</h2>
      {items.length === 0 ? (
        <p className="px-4 py-6 text-sm text-stone-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-stone-100 dark:divide-stone-800">
          {items.map((t) => {
            const st = statusOf(t.status);
            const unread = unreadForUser(t);
            return (
              <li key={t.id}>
                <Link href={`/suporte/${t.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50 dark:hover:bg-stone-800/50">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-medium">
                      {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-fuchsia-600" aria-label="Resposta nova" />}
                      <span className="truncate">{t.title}</span>
                    </p>
                    <p className="text-xs text-stone-500">
                      #{t.id} · {unread ? "Resposta nova do suporte · " : ""}
                      {fmtWhen(t.last_message_at)}
                    </p>
                  </div>
                  <Badge className={TONE_CLASS[st.tone]}>{st.label}</Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
