"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { sendClientError } from "@/components/error-reporter";
import { classifyError, reloadForNewVersion } from "@/lib/client-errors";

/** Tela amigável quando algo dá errado. A falha vai para o administrador. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const path = usePathname();
  const kind = classifyError(error);
  const [reloading, setReloading] = useState(kind === "versao");
  useEffect(() => {
    // App atualizado enquanto a página estava aberta: recarrega sozinho na versão nova.
    if (kind === "versao") {
      if (!reloadForNewVersion()) setReloading(false);
      return;
    }
    // Internet caiu: tenta de novo sozinho assim que a conexão voltar.
    if (kind === "conexao") {
      window.addEventListener("online", reset);
      return () => window.removeEventListener("online", reset);
    }
    // Com "digest" a falha foi no servidor e já foi registrada lá.
    if (!error.digest) sendClientError(error.message, { stack: (error.stack ?? "").split("\n").slice(0, 6).join("\n") });
  }, [error, kind, reset]);

  if (kind === "versao") {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-sm flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-4xl" aria-hidden>
          ✨
        </p>
        <h1 className="font-display text-2xl font-semibold">O app foi atualizado</h1>
        <p className="text-sm text-stone-500">
          {reloading
            ? "Carregando a versão nova…"
            : "Recarregue a página para usar a versão nova. Se você estava preenchendo algo, confira antes de salvar de novo."}
        </p>
        {!reloading && (
          <button
            onClick={() => window.location.reload()}
            className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white dark:bg-stone-100 dark:text-stone-900"
          >
            Recarregar
          </button>
        )}
      </main>
    );
  }

  if (kind === "conexao") {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-sm flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-4xl" aria-hidden>
          📶
        </p>
        <h1 className="font-display text-2xl font-semibold">Sem conexão</h1>
        <p className="text-sm text-stone-500">
          A internet caiu ou ficou instável. Confira o Wi-Fi ou os dados móveis; quando a conexão voltar, a tela
          tenta de novo sozinha.
        </p>
        <button onClick={reset} className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white dark:bg-stone-100 dark:text-stone-900">
          Tentar de novo
        </button>
      </main>
    );
  }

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
