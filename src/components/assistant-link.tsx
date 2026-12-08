"use client";

import { useEffect, useState } from "react";
import { whatsappLink } from "@/lib/format";

/**
 * Link do atendimento passo a passo (com IA opcional) para o salão deixar na
 * mensagem automática de saudação do WhatsApp Business. Funciona sem IA.
 */
export function AssistantLink({ slug, salonName, ai = false }: { slug: string; salonName: string; ai?: boolean }) {
  const [url, setUrl] = useState(`/${slug}/assistente`);
  const [copied, setCopied] = useState<"link" | "msg" | null>(null);
  useEffect(() => setUrl(`${window.location.origin}/${slug}/assistente`), [slug]);
  const message = `Olá! Que bom falar com você 💇 Para marcar seu horário no ${salonName} na hora, sem esperar resposta, toque no link e siga o passo a passo: ${url}`;

  async function copy(what: "link" | "msg") {
    await navigator.clipboard.writeText(what === "link" ? url : message);
    setCopied(what);
    setTimeout(() => setCopied(null), 2000);
  }

  const btn =
    "flex items-center justify-center rounded-xl px-2 py-2.5 text-xs font-semibold transition active:scale-[0.97]";

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 via-white to-sky-50 p-4 dark:border-violet-900/60 dark:from-violet-950/40 dark:via-stone-900 dark:to-sky-950/30">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-sky-500 text-lg text-white">
          ✨
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold">Link para a saudação do WhatsApp</p>
          <p className="text-xs text-stone-500">
            O cliente entra na conta e é guiado passo a passo: serviço, profissional, dia e horário.
            {ai && " Se preferir, pode conversar com o assistente de IA."}
          </p>
        </div>
      </div>
      <p className="truncate font-mono text-xs text-stone-500">{url.replace(/^https?:\/\//, "")}</p>
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => copy("link")}
          className={`${btn} bg-stone-900 text-white hover:bg-stone-800 dark:bg-stone-100 dark:text-stone-900`}
        >
          {copied === "link" ? "Copiado!" : "Copiar link"}
        </button>
        <button
          type="button"
          onClick={() => copy("msg")}
          className={`${btn} border border-stone-300 bg-white text-stone-800 hover:border-stone-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100`}
        >
          {copied === "msg" ? "Copiada!" : "Copiar mensagem"}
        </button>
        <a
          href={whatsappLink(null, message)}
          target="_blank"
          rel="noreferrer"
          className={`${btn} bg-[#1f9d55] text-white hover:bg-[#188247]`}
        >
          Enviar no WhatsApp
        </a>
      </div>
      <p className="text-[11px] text-stone-500">
        Dica: no WhatsApp Business, cole a mensagem em Ferramentas comerciais › Mensagem de saudação (e na de
        ausência). Assim todo cliente que chamar recebe o link na hora.
      </p>
    </div>
  );
}
