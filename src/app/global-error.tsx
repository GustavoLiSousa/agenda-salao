"use client";

import { useEffect } from "react";
import { sendClientError } from "@/components/error-reporter";
import { classifyError, reloadForNewVersion } from "@/lib/client-errors";

/** Último recurso: quando até o layout principal falha. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    const kind = classifyError(error);
    if (kind === "versao" && reloadForNewVersion()) return;
    if (kind === "conexao") {
      window.addEventListener("online", reset);
      return () => window.removeEventListener("online", reset);
    }
    if (!error.digest) sendClientError(error.message, { global: true });
  }, [error, reset]);
  return (
    <html lang="pt-BR">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0, textAlign: "center" }}>
        <div style={{ padding: 24, maxWidth: 360 }}>
          <h1 style={{ fontSize: 22 }}>Algo deu errado</h1>
          <p style={{ color: "#78716c", fontSize: 14 }}>Já avisamos o suporte. Tente de novo em instantes.</p>
          {error.digest && <p style={{ color: "#a8a29e", fontSize: 12, fontFamily: "monospace" }}>código {error.digest}</p>}
          <button onClick={reset} style={{ marginTop: 12, padding: "8px 16px", borderRadius: 12, border: 0, background: "#1c1917", color: "#fff" }}>
            Tentar de novo
          </button>
        </div>
      </body>
    </html>
  );
}
