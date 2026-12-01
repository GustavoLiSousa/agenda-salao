"use client";

import { useActionState, useEffect, useState } from "react";
import { Button, GhostButton, Notice, inputClass } from "@/components/ui";

export type FormState = { error?: string; ok?: number };
type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

const labelClass = "text-sm font-medium text-stone-700 dark:text-stone-300";

/** Abrir chamado ou mandar ideia. */
export function NewTicketForm({
  action,
  kind,
  page,
}: {
  action: Action;
  kind: "problema" | "ideia";
  page: string | null;
}) {
  const [state, submit, pending] = useActionState<FormState, FormData>(action, {});
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const problem = kind === "problema";
  return (
    <form action={submit} className="flex flex-col gap-4">
      <input type="hidden" name="kind" value={kind} />
      {page && <input type="hidden" name="page" value={page} />}
      <label className="flex flex-col gap-1.5">
        <span className={labelClass}>{problem ? "Resumo do problema" : "Sua ideia em uma frase"}</span>
        <input
          name="title"
          className={inputClass}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={120}
          placeholder={problem ? "Ex.: Não consigo remarcar um horário" : "Ex.: Lembrete de aniversário do cliente"}
          required
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={labelClass}>{problem ? "O que aconteceu?" : "Conte mais"}</span>
        <textarea
          name="body"
          className={`${inputClass} min-h-40 resize-y`}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={4000}
          placeholder={
            problem
              ? "O que você estava fazendo, o que esperava e o que apareceu na tela. Se tiver, diga o horário e o cliente envolvido."
              : "Como funcionaria, quem usaria e por que ajudaria no dia a dia do salão."
          }
          required
        />
        <span className="text-xs text-stone-500">{body.length}/4000</span>
      </label>
      {page && problem && <p className="text-xs text-stone-500">Página onde aconteceu: {page}</p>}
      {state.error && <Notice kind="error">{state.error}</Notice>}
      <Button disabled={pending}>{pending ? "Enviando..." : problem ? "Abrir chamado" : "Enviar ideia"}</Button>
    </form>
  );
}

/** Responder dentro do chamado (quem abriu ou o suporte). */
export function ReplyForm({ action, id, placeholder }: { action: Action; id: number; placeholder: string }) {
  const [state, submit, pending] = useActionState<FormState, FormData>(action, {});
  const [body, setBody] = useState("");
  useEffect(() => {
    if (state.ok) setBody("");
  }, [state.ok]);
  return (
    <form action={submit} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <textarea
        name="body"
        aria-label="Mensagem"
        className={`${inputClass} min-h-24 resize-y`}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={4000}
        placeholder={placeholder}
        required
      />
      {state.error && <Notice kind="error">{state.error}</Notice>}
      <div className="flex justify-end">
        <Button disabled={pending || !body.trim()}>{pending ? "Enviando..." : "Enviar mensagem"}</Button>
      </div>
    </form>
  );
}

/** Retorno de quem abriu: resolveu (com nota) ou não resolveu (com o que falta). */
export function FeedbackForm({ action, id, asked }: { action: Action; id: number; asked: boolean }) {
  const [state, submit, pending] = useActionState<FormState, FormData>(action, {});
  const [mode, setMode] = useState<"" | "sim" | "nao">("");
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium">
        {asked ? "O suporte marcou como corrigido. Resolveu para você?" : "O problema já foi resolvido?"}
      </p>
      <div className="flex flex-wrap gap-2">
        <GhostButton
          type="button"
          onClick={() => setMode("sim")}
          className={mode === "sim" ? "border-emerald-500! bg-emerald-50! ring-2 ring-emerald-500/30 dark:bg-emerald-950!" : ""}
        >
          👍 Sim, resolveu
        </GhostButton>
        <GhostButton
          type="button"
          onClick={() => setMode("nao")}
          className={mode === "nao" ? "border-red-400! bg-red-50! ring-2 ring-red-400/30 dark:bg-red-950!" : ""}
        >
          👎 Ainda não
        </GhostButton>
      </div>
      {mode && (
        <form action={submit} className="flex flex-col gap-3">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="solved" value={mode === "sim" ? "1" : "0"} />
          {mode === "sim" && (
            <div className="flex flex-col gap-1.5">
              <span className={labelClass}>Como foi o atendimento? (opcional)</span>
              <div className="flex gap-1" role="radiogroup" aria-label="Nota do atendimento">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={rating === n}
                    aria-label={`${n} de 5`}
                    onClick={() => setRating(rating === n ? 0 : n)}
                    className={`text-2xl leading-none ${n <= rating ? "text-amber-500" : "text-stone-300 dark:text-stone-600"}`}
                  >
                    ★
                  </button>
                ))}
              </div>
              <input type="hidden" name="rating" value={rating || ""} />
            </div>
          )}
          <label className="flex flex-col gap-1.5">
            <span className={labelClass}>{mode === "sim" ? "Quer deixar um comentário? (opcional)" : "O que ainda não está funcionando?"}</span>
            <textarea
              name="comment"
              className={`${inputClass} min-h-20 resize-y`}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={4000}
              required={mode === "nao"}
            />
          </label>
          {state.error && <Notice kind="error">{state.error}</Notice>}
          <Button disabled={pending}>{pending ? "Enviando..." : mode === "sim" ? "Confirmar que resolveu" : "Reabrir o chamado"}</Button>
        </form>
      )}
    </div>
  );
}
