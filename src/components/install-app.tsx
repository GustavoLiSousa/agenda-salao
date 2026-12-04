"use client";

import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
const KEY = "agenda_instalar_fechado";

/**
 * Convite para colocar o salão na tela inicial do celular. Só aparece quando
 * o atalho ainda não está instalado (aberto pelo atalho, o convite some).
 * Fechar o convite vale só para este salão, por 14 dias.
 */
export function InstallApp({ salonName, salonSlug }: { salonName: string; salonSlug?: string }) {
  const key = salonSlug ? `${KEY}:${salonSlug}` : KEY;
  const [mode, setMode] = useState<"hidden" | "android" | "ios" | "other">("hidden");
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    let closed = false;
    try {
      closed = Number(localStorage.getItem(key) ?? 0) > Date.now();
    } catch {}
    if (standalone || closed) return;

    // Sempre oferece o atalho no primeiro acesso: no iPhone e nos navegadores
    // sem o pedido automático de instalação, mostramos o passo a passo.
    const ua = navigator.userAgent;
    setMode(/iphone|ipad|ipod/i.test(ua) ? "ios" : "other");

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallEvent);
      setMode("android");
    };
    const onInstalled = () => setMode("hidden");
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [key]);

  if (mode === "hidden") return null;

  const close = () => {
    try {
      localStorage.setItem(key, String(Date.now() + 14 * 86_400_000));
    } catch {}
    setMode("hidden");
  };

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm dark:border-brand-900 dark:bg-brand-950">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">Tenha o {salonName} no seu celular</p>
          <p className="text-stone-600 dark:text-stone-400">
            Crie o atalho do salão na tela do celular e agende com um toque, como um app.
          </p>
        </div>
        <button onClick={close} aria-label="Fechar" className="-m-1 p-1 text-lg leading-none text-stone-400">
          ×
        </button>
      </div>
      {mode === "android" && event ? (
        <button
          onClick={async () => {
            await event.prompt();
            const choice = await event.userChoice;
            if (choice.outcome === "accepted") setMode("hidden");
          }}
          className="self-start rounded-xl bg-stone-900 px-4 py-2 font-semibold text-white dark:bg-stone-100 dark:text-stone-900"
        >
          Criar atalho no celular
        </button>
      ) : help && mode === "other" ? (
        <ol className="list-decimal pl-5 text-stone-700 dark:text-stone-300">
          <li>
            Abra o menu do navegador (os <b>três pontinhos ⋮</b> no canto da tela).
          </li>
          <li>
            Toque em <b>Adicionar à tela inicial</b> ou <b>Instalar app</b>.
          </li>
          <li>
            Confirme. O ícone do salão aparece junto dos seus apps.
          </li>
        </ol>
      ) : help ? (
        <ol className="list-decimal pl-5 text-stone-700 dark:text-stone-300">
          <li>
            Toque em <b>Compartilhar</b> (o quadrado com a seta para cima, embaixo da tela).
          </li>
          <li>
            Escolha <b>Adicionar à Tela de Início</b>.
          </li>
          <li>
            Toque em <b>Adicionar</b>.
          </li>
        </ol>
      ) : (
        <button
          onClick={() => setHelp(true)}
          className="self-start rounded-xl bg-stone-900 px-4 py-2 font-semibold text-white dark:bg-stone-100 dark:text-stone-900"
        >
          Como instalar
        </button>
      )}
    </div>
  );
}
