"use client";

import Link from "next/link";
import { useState } from "react";
import { AssistantChat } from "./chat";
import { GuidedBooking } from "./guided";

type Props = { slug: string; salonName: string; firstName: string | null; askPhone: boolean; initialPhone?: string; guest?: boolean; waitlist?: boolean };

/** Passo a passo (padrão, sem IA) ou conversa escrita com a IA, quando o salão tem. */
export function AssistantModes({ ai, pushKey, waitlist, ...props }: Props & { ai: boolean; pushKey: string }) {
  const [mode, setMode] = useState<"guiado" | "ia">("guiado");
  if (mode === "ia") {
    return (
      <>
        <button
          type="button"
          onClick={() => setMode("guiado")}
          className="self-start pt-3 text-xs font-medium text-brand-700 underline dark:text-brand-300"
        >
          ‹ Voltar para o passo a passo
        </button>
        <AssistantChat {...props} />
      </>
    );
  }
  return (
    <>
      <div className="flex-1 overflow-y-auto py-4">
        <GuidedBooking {...props} pushKey={pushKey} waitlist={waitlist} />
      </div>
      <p className="border-t border-stone-200 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-center text-xs text-stone-500 dark:border-stone-800">
        {ai && (
          <>
            Prefere escrever?{" "}
            <button type="button" onClick={() => setMode("ia")} className="font-medium underline">
              Conversar com o assistente
            </button>
            {" · "}
          </>
        )}
        <Link href={`/${props.slug}/agendar`} className="underline">
          Tela de agendamento
        </Link>
      </p>
    </>
  );
}
