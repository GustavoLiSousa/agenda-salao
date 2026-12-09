"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { classifyError, reloadForNewVersion } from "@/lib/client-errors";

let sent = 0;

/** Manda a falha que aconteceu no celular/navegador para o administrador (no máximo 5 por página). */
export async function sendClientError(message: string, details: Record<string, unknown> = {}) {
  if (sent >= 5 || !message) return;
  // app atualizado no meio do uso ou internet caída não são defeito: não vão para o relatório
  if (classifyError(message)) return;
  sent++;
  try {
    await createClient().rpc("log_app_error", {
      p_source: "navegador",
      p_message: message.slice(0, 500),
      p_path: window.location.pathname,
      p_digest: null,
      p_details: { ...details, userAgent: navigator.userAgent.slice(0, 200) },
    });
    // falha nova avisa o administrador na hora (e-mail/WhatsApp/celular)
    fetch("/api/alertas-adm", { method: "POST", keepalive: true }).catch(() => {});
  } catch {
    // sem internet: ignora
  }
}

/** Escuta falhas soltas do app no navegador (fora das telas de erro). */
export function ErrorReporter() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      // só erros do próprio app (ignora extensões do navegador e scripts de fora)
      if (!e.filename || !e.filename.startsWith(window.location.origin)) return;
      const kind = classifyError(e.error ?? e.message);
      if (kind === "versao") reloadForNewVersion();
      if (kind) return;
      sendClientError(e.message, { file: e.filename.replace(window.location.origin, ""), line: e.lineno });
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const r = e.reason as { message?: string; stack?: string } | undefined;
      if (!r?.stack || !r.stack.includes(window.location.origin)) return;
      const kind = classifyError(r);
      if (kind === "versao") reloadForNewVersion();
      if (kind) return;
      sendClientError(r.message ?? String(e.reason), { kind: "promise" });
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
