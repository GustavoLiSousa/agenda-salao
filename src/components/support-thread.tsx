import { fmtWhen, type TicketMessage } from "@/lib/support";

/** Conversa do chamado: quem abriu à esquerda, o suporte à direita, avisos no meio. */
export function SupportThread({ messages, viewer }: { messages: TicketMessage[]; viewer: "usuario" | "admin" }) {
  return (
    <ol className="flex flex-col gap-3">
      {messages.map((m) => {
        if (m.author === "sistema") {
          return (
            <li key={m.id} className="text-center text-xs text-stone-500">
              <span className="inline-block max-w-full break-words rounded-full bg-stone-100 px-3 py-1 dark:bg-stone-800">
                {m.body} · {fmtWhen(m.created_at)}
              </span>
            </li>
          );
        }
        const mine = m.author === viewer;
        const support = m.author === "admin";
        return (
          <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
            <div
              className={`min-w-0 max-w-[85%] rounded-2xl px-4 py-2.5 ${
                support
                  ? "bg-fuchsia-50 text-stone-900 ring-1 ring-fuchsia-200 dark:bg-fuchsia-950/60 dark:text-stone-100 dark:ring-fuchsia-900"
                  : "bg-stone-100 text-stone-900 dark:bg-stone-800 dark:text-stone-100"
              }`}
            >
              <p className="text-xs font-semibold text-stone-500">
                {support ? "Suporte Agenda Inteligente" : (m.author_name ?? "Quem abriu")} · {fmtWhen(m.created_at)}
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.body}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
