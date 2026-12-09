"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { APP_VERSION } from "@/lib/app-version";

const CHECK_EVERY = 10 * 60_000; // com a aba aberta, confere a cada 10 min
const MIN_GAP = 60_000; // ao voltar para a aba, no máximo uma conferência por minuto

/**
 * Percebe quando o app foi atualizado com a página aberta (ex.: aba esquecida aberta).
 * Na próxima troca de tela, carrega a versão nova sozinho; enquanto isso mostra um aviso
 * com o botão "Atualizar". Assim os botões não chamam funções que não existem mais.
 */
export function VersionWatcher() {
  const [stale, setStale] = useState(false);
  const staleRef = useRef(false);
  const pathname = usePathname();
  const firstPath = useRef(pathname);

  useEffect(() => {
    if (APP_VERSION === "dev") return;
    let last = Date.now();
    const check = async () => {
      if (staleRef.current || document.visibilityState !== "visible") return;
      last = Date.now();
      try {
        const res = await fetch("/api/versao", { cache: "no-store" });
        if (!res.ok) return;
        const { version } = (await res.json()) as { version?: string };
        if (version && version !== "dev" && version !== APP_VERSION) {
          staleRef.current = true;
          setStale(true);
        }
      } catch {
        // sem internet: confere depois
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last > MIN_GAP) check();
    };
    const timer = setInterval(check, CHECK_EVERY);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  // trocou de tela com o app desatualizado: carrega a tela nova já na versão nova
  useEffect(() => {
    if (pathname !== firstPath.current && staleRef.current) window.location.reload();
    firstPath.current = pathname;
  }, [pathname]);

  if (!stale) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-stone-900 px-4 py-3 text-sm text-white shadow-lg dark:bg-stone-100 dark:text-stone-900"
    >
      <span>O app foi atualizado. Toque em Atualizar para usar a versão nova.</span>
      <button
        onClick={() => window.location.reload()}
        className="shrink-0 rounded-xl bg-white px-3 py-1.5 font-semibold text-stone-900 dark:bg-stone-900 dark:text-white"
      >
        Atualizar
      </button>
    </div>
  );
}
