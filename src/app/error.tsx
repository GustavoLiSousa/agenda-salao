"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { sendClientError } from "@/components/error-reporter";

/** Tela amigável quando algo dá errado. A falha vai para o administrador. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const path = usePathname();
  useEffect(() => {
    // Com "digest" a falha foi no servidor e já foi registrada lá.
    if (!error.digest) sendClientError(error.message, { stack: (error.stack ?? "").split("\n").slice(0, 6).join("\n") });
  }, [error]);
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-sm flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-4xl" aria-hidden>
        😕
      </p>
      <h1 className="font-display text-2xl font-semibold">Algo deu errado</h1>
      <p className="text-sm text-stone-500">
        Já avisamos o suporte. Tente de novo; se continuar, fale com o salão ou com o suporte da Agenda Inteligente.
      </p>
      {error.digest && <p className="font-mono text-xs text-stone-400">código {error.digest}</p>}
      <div className="flex gap-2">
        <button onClick={reset} className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white dark:bg-stone-100 dark:text-stone-900">
          Tentar de novo
        </button>
        <Link href="/" className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium dark:border-stone-700">
          Início
        </Link>
      </div>
      <Link
        href={`/suporte/novo?tipo=problema&pagina=${encodeURIComponent(path ?? "")}`}
        className="text-sm text-stone-500 underline underline-offset-4 hover:text-stone-900 dark:hover:text-stone-100"
      >
        Relatar o problema ao suporte
      </Link>
    </main>
  );
}
