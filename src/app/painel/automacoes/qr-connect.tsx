"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";
import { checkQr, connectQr, disconnectQr, type QrResult } from "./qr-actions";

/**
 * Conectar o WhatsApp do salão lendo um QR code, como no WhatsApp Web.
 * O QR muda sozinho a cada ~30 segundos até ser lido.
 */
export function QrConnect({ connected, label }: { connected: boolean; label: string | null }) {
  const router = useRouter();
  const [res, setRes] = useState<QrResult | null>(null);
  const [pending, start] = useTransition();
  const ticks = useRef(0);

  const waiting = res?.state === "connecting" || (res?.state === "close" && !!res.qr);

  useEffect(() => {
    if (!waiting) return;
    ticks.current = 0;
    const id = setInterval(async () => {
      ticks.current += 1;
      // a cada 10 voltas (30 s) pede um QR novo; nas outras só confere se já leu
      const next = await checkQr(ticks.current % 10 === 0);
      if (next.state === "open") {
        setRes(next);
        router.refresh();
        return;
      }
      if (ticks.current > 100) {
        setRes({ state: "close", error: "O QR code expirou. Toque em Gerar QR code de novo." });
        return;
      }
      if (next.qr) setRes((r) => ({ ...(r ?? next), qr: next.qr, state: next.state }));
    }, 3000);
    return () => clearInterval(id);
  }, [waiting, router]);

  if (connected && res?.state !== "connecting") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
        <span>
          ✅ WhatsApp conectado por QR code · <b>{label}</b>
        </span>
        <div className="flex items-center gap-4">
          <button
            type="button"
            disabled={pending}
            onClick={() => start(async () => setRes(await connectQr()))}
            className="text-sm font-medium underline-offset-2 hover:underline"
          >
            Ler de novo
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                if (!confirm("Desconectar o WhatsApp do salão? Os avisos deixam de sair pelo WhatsApp.")) return;
                setRes(await disconnectQr());
                router.refresh();
              })
            }
            className="text-sm font-medium text-rose-700 underline-offset-2 hover:underline dark:text-rose-300"
          >
            Desconectar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {res?.error && <Notice kind="error">{res.error}</Notice>}
      {res?.state === "open" ? (
        <Notice kind="success">WhatsApp conectado{res.number ? ` (${res.number})` : ""}. Mande um teste logo abaixo.</Notice>
      ) : res?.qr ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-stone-200 p-4 sm:flex-row sm:items-start dark:border-stone-800">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={res.qr} alt="QR code para conectar o WhatsApp" className="h-60 w-60 shrink-0 rounded-lg bg-white p-2" />
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-stone-600 dark:text-stone-300">
            <li>Abra o WhatsApp (ou WhatsApp Business) no celular do salão.</li>
            <li>
              Toque em <b>⋮ Mais opções</b> (Android) ou <b>Configurações</b> (iPhone) › <b>Dispositivos conectados</b> ›{" "}
              <b>Conectar um dispositivo</b>.
            </li>
            <li>Aponte a câmera para este QR code. Esta tela avisa sozinha quando conectar.</li>
            <li className="text-xs text-stone-500">O celular pode ficar desligado depois; o WhatsApp continua funcionando nele normalmente.</li>
          </ol>
        </div>
      ) : null}
      {res?.state !== "open" && (
        <div>
          <Button type="button" disabled={pending} onClick={() => start(async () => setRes(await connectQr()))}>
            {pending ? "Gerando..." : res?.qr ? "Gerar outro QR code" : "Gerar QR code"}
          </Button>
        </div>
      )}
    </div>
  );
}
