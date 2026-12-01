"use client";

import { useEffect } from "react";

/**
 * Quem abre o salão pelo atalho da tela do celular (app instalado) precisa
 * entrar na conta antes de usar. Vale também para atalhos antigos, criados
 * antes de o atalho abrir pela tela de login.
 */
export function AppLoginGate({ loggedIn, loginHref }: { loggedIn: boolean; loginHref: string }) {
  useEffect(() => {
    if (loggedIn) return;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) window.location.replace(loginHref);
  }, [loggedIn, loginHref]);
  return null;
}
