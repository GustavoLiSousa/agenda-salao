"use client";

import { useState, useTransition } from "react";
import { isValidPoint, type Point } from "@/lib/geo";
import { findAddressOnMap } from "./actions";

const mapLink = (p: Point) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;

/**
 * Marca o salão no mapa, para ele aparecer em "Salões perto de você".
 * Dois jeitos: GPS do celular estando no salão (mais certo) ou achar pelo endereço.
 * Só grava quando o dono toca em "Salvar ajustes".
 */
export function LocationPicker({ initial }: { initial: Point | null }) {
  const [point, setPoint] = useState<Point | null>(initial);
  const [changed, setChanged] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "warn" | "error"; text: string } | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [pending, startTransition] = useTransition();

  const set = (p: Point | null, m: typeof msg) => {
    setPoint(p);
    setChanged(true);
    setMsg(m);
  };

  const useGps = () => {
    if (!("geolocation" in navigator)) {
      setMsg({ kind: "error", text: "Este aparelho não informa a localização. Use “Achar pelo endereço”." });
      return;
    }
    setGpsBusy(true);
    setMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsBusy(false);
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!isValidPoint(p)) {
          setMsg({ kind: "error", text: "O celular mandou uma localização estranha. Tente de novo." });
          return;
        }
        const acc = Math.round(pos.coords.accuracy);
        set(
          p,
          acc > 150
            ? {
                kind: "warn",
                text: `Pegamos a localização, mas com pouca precisão (uns ${acc} m). Se puder, ligue o GPS e toque de novo. Confira no mapa e toque em Salvar ajustes.`,
              }
            : { kind: "ok", text: "Localização do salão capturada. Confira no mapa e toque em Salvar ajustes." },
        );
      },
      (err) => {
        setGpsBusy(false);
        setMsg({
          kind: "error",
          text:
            err.code === err.PERMISSION_DENIED
              ? "A localização está bloqueada neste navegador. Libere nos ajustes do navegador ou use “Achar pelo endereço”."
              : "Não conseguimos pegar a localização agora. Confira se o GPS está ligado e tente de novo.",
        });
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  };

  const fromAddress = (button: HTMLButtonElement) => {
    const field = button.form?.elements.namedItem("address");
    const address = field instanceof HTMLInputElement ? field.value : "";
    setMsg(null);
    startTransition(async () => {
      const r = await findAddressOnMap(address);
      if (!r.ok) setMsg({ kind: "error", text: r.error });
      else
        set(r.point, {
          kind: "warn",
          text: `Achamos: ${r.label}. Confira no mapa se é o lugar certo e toque em Salvar ajustes.`,
        });
    });
  };

  const btn =
    "rounded-xl border border-stone-300 px-3.5 py-2 text-sm font-medium transition hover:border-stone-500 disabled:opacity-50 dark:border-stone-700";
  const tone = {
    ok: "text-emerald-700 dark:text-emerald-300",
    warn: "text-amber-700 dark:text-amber-300",
    error: "text-red-600 dark:text-red-400",
  };

  return (
    <div className="flex flex-col gap-3 sm:col-span-2">
      <input type="hidden" name="location_changed" value={changed ? "1" : "0"} />
      <input type="hidden" name="latitude" value={point ? String(point.lat) : ""} />
      <input type="hidden" name="longitude" value={point ? String(point.lng) : ""} />

      {point ? (
        <p className="text-sm">
          <span className="font-medium text-emerald-700 dark:text-emerald-300">✓ Marcado no mapa.</span>{" "}
          <a href={mapLink(point)} target="_blank" rel="noreferrer" className="text-brand-700 underline dark:text-brand-300">
            Ver no mapa
          </a>
          {changed && <span className="text-stone-500"> (ainda falta salvar)</span>}
        </p>
      ) : (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          Ainda não marcado: clientes por perto não veem seu salão na lista de salões próximos.
          {changed && <span className="text-stone-500"> (ainda falta salvar)</span>}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={useGps} disabled={gpsBusy || pending} className={btn}>
          {gpsBusy ? "Pegando localização…" : "📍 Estou no salão: usar minha localização"}
        </button>
        <button
          type="button"
          onClick={(e) => fromAddress(e.currentTarget)}
          disabled={gpsBusy || pending}
          className={btn}
        >
          {pending ? "Procurando…" : "🔎 Achar pelo endereço"}
        </button>
        {point && (
          <button
            type="button"
            onClick={() => set(null, { kind: "warn", text: "O salão sai do mapa quando você salvar." })}
            disabled={gpsBusy || pending}
            className={`${btn} text-red-600`}
          >
            Tirar do mapa
          </button>
        )}
      </div>

      {msg && <p className={`text-sm ${tone[msg.kind]}`}>{msg.text}</p>}
    </div>
  );
}
