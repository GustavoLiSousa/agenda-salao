"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CLIENT_LOCATION_COOKIE, distanceMeters, parsePoint, pointToString, type Point } from "@/lib/geo";

type State = "init" | "asking" | "idle" | "denied" | "error" | "unsupported" | "off";

// Guardados só neste aparelho
const OFF_KEY = "agenda-local-desligado"; // cliente pediu para não usar a localização
const ASKED_KEY = "agenda-local-perguntado"; // quando abrimos o pedido do navegador pela última vez

function readCookie(): Point | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${CLIENT_LOCATION_COOKIE}=([^;]*)`));
  return m ? parsePoint(decodeURIComponent(m[1])) : null;
}

function writeCookie(p: Point | null) {
  const secure = location.protocol === "https:" ? "; secure" : "";
  document.cookie = p
    ? `${CLIENT_LOCATION_COOKIE}=${encodeURIComponent(pointToString(p))}; path=/; max-age=${30 * 86_400}; samesite=lax${secure}`
    : `${CLIENT_LOCATION_COOKIE}=; path=/; max-age=0; samesite=lax${secure}`;
}

function storageGet(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // navegação anônima: tudo bem, só não lembramos
  }
}

/**
 * Pega a localização do cliente no navegador e guarda num cookie, para o
 * servidor montar a lista "Salões perto de você". Cuida de quem nega a
 * localização, de aparelho sem GPS e de quem não quer usar.
 */
export function NearbyLocator({ known }: { known: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<State>("init");
  const busy = useRef(false);
  const started = useRef(false);

  const locate = useCallback(() => {
    if (busy.current) return;
    if (!("geolocation" in navigator)) {
      setState("unsupported");
      return;
    }
    busy.current = true;
    setState("asking");
    storageSet(ASKED_KEY, String(Date.now()));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        busy.current = false;
        storageSet(OFF_KEY, null);
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        const prev = readCookie();
        setState("idle");
        // só recarrega a lista se a pessoa andou mais de 150 m
        if (!prev || distanceMeters(prev, next) > 150) {
          writeCookie(next);
          router.refresh();
        }
      },
      (err) => {
        busy.current = false;
        setState(err.code === err.PERMISSION_DENIED ? "denied" : "error");
      },
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 5 * 60_000 },
    );
  }, [router]);

  useEffect(() => {
    if (started.current) return; // só na primeira abertura da tela
    started.current = true;
    (async () => {
      if (!("geolocation" in navigator)) {
        setState(known ? "idle" : "unsupported");
        return;
      }
      if (storageGet(OFF_KEY)) {
        setState("off");
        return;
      }
      let perm: PermissionState | "unknown" = "unknown";
      try {
        perm = (await navigator.permissions?.query({ name: "geolocation" }))?.state ?? "unknown";
      } catch {
        // Safari antigo não tem essa consulta
      }
      if (perm === "denied") {
        setState("denied");
        return;
      }
      // Já liberou: atualiza em silêncio. Ainda não temos a posição: pergunta,
      // mas no máximo uma vez por dia (se a pessoa fechou o aviso, não insistimos).
      const askedAt = Number(storageGet(ASKED_KEY) ?? 0);
      const askedRecently = perm !== "granted" && Date.now() - askedAt < 86_400_000;
      if (perm === "granted" || (!known && !askedRecently)) locate();
      else setState("idle");
    })();
  }, [known, locate]);

  const turnOff = () => {
    storageSet(OFF_KEY, "1");
    writeCookie(null);
    setState("off");
    router.refresh();
  };

  const retry = (
    <button
      type="button"
      onClick={locate}
      className="self-start rounded-xl bg-[linear-gradient(110deg,#c026d3,#f43f5e_60%,#fb923c)] px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-fuchsia-900/20"
    >
      📍 Ver salões perto de mim
    </button>
  );
  const box =
    "flex flex-col gap-3 rounded-2xl border border-stone-200/80 bg-white p-4 text-sm text-stone-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300";

  if (state === "init" || state === "asking") {
    if (known) return <p className="text-xs text-stone-500">Atualizando sua localização…</p>;
    return (
      <div className={box} aria-live="polite">
        <p className="flex items-center gap-2">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
          Procurando salões perto de você…
        </p>
        <p className="text-xs text-stone-500">Se o celular perguntar, toque em “Permitir” para usar sua localização.</p>
      </div>
    );
  }

  if (state === "denied") {
    return (
      <div className={box}>
        <p>
          A localização está bloqueada neste navegador, então não dá para mostrar os salões mais perto.
          {known && " As distâncias abaixo são de onde você estava da última vez."}
        </p>
        <p className="text-xs text-stone-500">
          Para liberar, toque no cadeado ao lado do endereço do site (ou nos ajustes do navegador), permita a
          localização e toque no botão abaixo. Enquanto isso, você pode buscar pelo nome, bairro ou cidade lá em cima.
        </p>
        {retry}
      </div>
    );
  }

  if (state === "error") {
    return (
      <div className={box}>
        <p>Não conseguimos achar sua localização agora. Confira se o GPS do celular está ligado e tente de novo.</p>
        {retry}
      </div>
    );
  }

  if (state === "unsupported") {
    return (
      <div className={box}>
        <p>Este aparelho não informa a localização. Use a busca lá em cima pelo nome, bairro ou cidade do salão.</p>
      </div>
    );
  }

  if (state === "off" || !known) {
    return (
      <div className={box}>
        <p>Veja os salões mais perto de você, com a distância de cada um. Ou busque pelo nome lá em cima.</p>
        {retry}
      </div>
    );
  }

  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
      <span>Distância em linha reta de onde você está.</span>
      <button type="button" onClick={locate} className="font-medium text-brand-700 underline-offset-4 hover:underline dark:text-brand-300">
        Atualizar
      </button>
      <button type="button" onClick={turnOff} className="underline-offset-4 hover:underline">
        Não usar minha localização
      </button>
    </p>
  );
}
