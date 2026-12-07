"use client";

import Link from "next/link";
import { Fragment, useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Button, Field, Notice } from "@/components/ui";
import type { ChatTurn, Proposal } from "@/lib/assistant";
import { askAssistant, confirmAssistantBooking, type ConfirmState } from "./actions";

type Msg = ChatTurn & { proposal?: Proposal | null };

const SUGGESTIONS = [
  "Quero marcar um horário",
  "Quais serviços vocês fazem?",
  "Tem horário livre amanhã?",
  "Ver meus agendamentos",
];

/** Deixa clicáveis os links do próprio app que a IA manda (ex.: /salao/agendamento/...). */
function RichText({ text }: { text: string }) {
  const parts = text.split(/(\/[a-z0-9-]+\/agendamento\/[0-9a-f-]{36}|https?:\/\/\S+)/gi);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          p.startsWith("/") ? (
            <Link key={i} href={p} className="font-semibold underline">
              abrir agendamento
            </Link>
          ) : (
            <a key={i} href={p} className="underline" target="_blank" rel="noreferrer">
              {p}
            </a>
          )
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

export function ProposalCard({
  slug,
  proposal,
  askPhone,
  askName,
}: {
  slug: string;
  proposal: Proposal;
  askPhone: boolean;
  askName: boolean;
}) {
  const [state, action, pending] = useActionState<ConfirmState, FormData>(confirmAssistantBooking, {});
  return (
    <form
      action={action}
      className="mt-2 flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-sm shadow-sm dark:border-stone-700 dark:bg-stone-900"
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="service_id" value={proposal.service_id} />
      <input type="hidden" name="professional_id" value={proposal.professional_id} />
      <input type="hidden" name="starts_at" value={proposal.starts_at} />
      <div>
        <p className="font-semibold">{proposal.service_name}</p>
        <p className="text-stone-600 dark:text-stone-300">com {proposal.professional_name}</p>
        <p className="mt-1 capitalize">{proposal.when_label}</p>
        <p className="text-stone-500">
          {proposal.duration_label} · {proposal.price_label}
        </p>
      </div>
      {askName && <Field label="Seu nome" name="name" required autoComplete="name" />}
      {askPhone && (
        <Field label="Seu WhatsApp com DDD" name="phone" required inputMode="tel" autoComplete="tel" />
      )}
      {state.error && <Notice kind="error">{state.error}</Notice>}
      <Button type="submit" disabled={pending}>
        {pending ? "Confirmando..." : "Confirmar horário"}
      </Button>
    </form>
  );
}

export function AssistantChat({
  slug,
  salonName,
  firstName,
  askPhone,
}: {
  slug: string;
  salonName: string;
  firstName: string | null;
  askPhone: boolean;
}) {
  const storageKey = `agenda-salao:assistente:${slug}`;
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);

  // conversa guardada só nesta aba (volta ao recarregar a página)
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(saved)) setMessages(saved);
    } catch {}
  }, [storageKey]);
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(messages.slice(-30)));
    } catch {}
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, storageKey, pending]);

  function send(text: string) {
    const clean = text.trim();
    if (!clean || pending) return;
    const next: Msg[] = [...messages, { role: "user", text: clean }];
    setMessages(next);
    setInput("");
    setError(null);
    startTransition(async () => {
      const res = await askAssistant(
        slug,
        next.map(({ role, text }) => ({ role, text })),
      );
      if (res.error) {
        setError(res.error);
        return;
      }
      setMessages((m) => [...m, { role: "assistant", text: res.reply ?? "", proposal: res.proposal ?? null }]);
    });
  }

  const lastProposalIndex = messages.findLastIndex((m) => m.proposal);

  return (
    <>
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto py-4">
        <div className="max-w-[85%] self-start rounded-2xl rounded-tl-sm bg-stone-100 px-4 py-2.5 text-sm dark:bg-stone-800">
          Oi{firstName ? `, ${firstName}` : ""}! Sou o assistente do {salonName}. Posso mostrar serviços e horários
          livres, conferir seus agendamentos e marcar um horário para você. Como posso ajudar?
        </div>

        {messages.map((m, i) =>
          m.role === "user" ? (
            <div
              key={i}
              className="max-w-[85%] self-end whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-stone-900 px-4 py-2.5 text-sm text-white dark:bg-stone-100 dark:text-stone-900"
            >
              {m.text}
            </div>
          ) : (
            <div key={i} className="max-w-[90%] self-start">
              <div className="whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-stone-100 px-4 py-2.5 text-sm dark:bg-stone-800">
                <RichText text={m.text} />
              </div>
              {m.proposal && i === lastProposalIndex && (
                <ProposalCard slug={slug} proposal={m.proposal} askPhone={askPhone} askName={!firstName} />
              )}
            </div>
          ),
        )}

        {pending && (
          <div className="self-start rounded-2xl rounded-tl-sm bg-stone-100 px-4 py-2.5 text-sm text-stone-500 dark:bg-stone-800">
            digitando...
          </div>
        )}
        {error && <Notice kind="error">{error}</Notice>}

        {messages.length === 0 && !pending && (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => send(s)}
                className="rounded-full border border-stone-300 px-3 py-1.5 text-sm hover:border-stone-500 dark:border-stone-700"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="sticky bottom-0 flex gap-2 border-t border-stone-200 bg-[#f7f5f2] py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] dark:border-stone-800 dark:bg-stone-950"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Escreva sua mensagem"
          maxLength={1000}
          className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-base outline-none focus:border-stone-500 dark:border-stone-700 dark:bg-stone-900"
        />
        <Button type="submit" disabled={pending || !input.trim()}>
          Enviar
        </Button>
      </form>
      <p className="pb-2 text-center text-[11px] text-stone-400">
        Prefere escolher sozinho?{" "}
        <Link href={`/${slug}/agendar`} className="underline">
          Tela de agendamento
        </Link>
      </p>
    </>
  );
}
