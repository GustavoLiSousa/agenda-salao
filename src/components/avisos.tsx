"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

// ---------------------------------------------------------------------
// Notificação no celular (Web Push)
// ---------------------------------------------------------------------

type PushState = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on" | "error";

function keyToBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

async function saveSubscription(sub: PushSubscription) {
  const json = sub.toJSON();
  const { error } = await createClient().rpc("save_push_subscription", {
    p_endpoint: sub.endpoint,
    p_p256dh: json.keys?.p256dh ?? "",
    p_auth: json.keys?.auth ?? "",
    p_user_agent: navigator.userAgent.slice(0, 300),
  });
  if (error) throw new Error(error.message);
}

export function usePush(publicKey: string) {
  const [state, setState] = useState<PushState>("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported || !publicKey) {
        // no iPhone os avisos só existem com o app na tela de início
        if (alive) setState(isIos() && !isStandalone() ? "ios-install" : "unsupported");
        return;
      }
      try {
        const reg = await navigator.serviceWorker.register("/sw.js");
        const sub = await reg.pushManager.getSubscription();
        if (!alive) return;
        if (Notification.permission === "denied") return setState("denied");
        if (sub) {
          // confirma no banco que este aparelho é desta conta (troca de conta no mesmo celular)
          await saveSubscription(sub).catch(() => {});
          if (alive) setState("on");
          return;
        }
        if (Notification.permission === "granted") {
          // permissão já dada: liga sozinho
          const fresh = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) });
          await saveSubscription(fresh);
          if (alive) setState("on");
          return;
        }
        setState("off");
      } catch {
        if (alive) setState("off");
      }
    })();
    return () => {
      alive = false;
    };
  }, [publicKey]);

  const enable = useCallback(async () => {
    setMessage("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) }));
      await saveSubscription(sub);
      setState("on");
    } catch (e) {
      setState("error");
      setMessage((e as Error).message);
    }
  }, [publicKey]);

  const disable = useCallback(async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await createClient().rpc("remove_push_subscription", { p_endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
    } catch {}
    setState("off");
  }, []);

  return { state, message, enable, disable };
}

const box = "flex flex-col gap-3 rounded-2xl border p-4 text-sm";
const brandBox = `${box} border-brand-200 bg-brand-50 text-brand-950 dark:border-brand-900 dark:bg-brand-950 dark:text-brand-100`;
const btn =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-stone-800 active:scale-[0.98] disabled:opacity-60 dark:bg-stone-100 dark:text-stone-900";
const linkBtn = "text-sm font-medium text-stone-500 underline-offset-2 hover:underline";

function IosSteps() {
  return (
    <ol className="list-decimal space-y-1 pl-5">
      <li>
        Abra este site no <b>Safari</b>.
      </li>
      <li>
        Toque em <b>Compartilhar</b> (o quadrado com a seta) e depois em <b>Adicionar à Tela de Início</b>.
      </li>
      <li>
        Abra o <b>Agenda</b> pela tela de início, entre e volte aqui em <b>Avisos</b>.
      </li>
    </ol>
  );
}

/** Cartão completo da tela Avisos: ligar, desligar e ajuda. */
export function PushSettings({ publicKey }: { publicKey: string }) {
  const { state, message, enable, disable } = usePush(publicKey);
  const [busy, setBusy] = useState(false);

  if (state === "loading") return <div className={`${box} border-stone-200 dark:border-stone-800`}>Verificando este aparelho…</div>;

  if (state === "on")
    return (
      <div className={`${box} border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100`}>
        <p className="font-semibold">🔔 Avisos ligados neste aparelho</p>
        <p>Quando um cliente marcar, remarcar ou desmarcar um horário seu, chega uma notificação aqui na hora, mesmo com o app fechado.</p>
        <button type="button" onClick={disable} className={`${linkBtn} self-start`}>
          Desligar neste aparelho
        </button>
      </div>
    );

  if (state === "ios-install")
    return (
      <div className={brandBox}>
        <p className="font-semibold">No iPhone, primeiro coloque o app na tela de início</p>
        <p>A Apple só deixa sites mandarem notificação depois que eles viram um ícone na tela de início:</p>
        <IosSteps />
      </div>
    );

  if (state === "unsupported")
    return (
      <div className={`${box} border-stone-200 dark:border-stone-800`}>
        <p className="font-semibold">Este navegador não recebe notificações</p>
        <p className="text-stone-600 dark:text-stone-400">
          Use o Chrome no Android ou no computador, ou o app na tela de início do iPhone. Enquanto isso, com o painel aberto você
          recebe o aviso com som aqui mesmo.
        </p>
      </div>
    );

  if (state === "denied")
    return (
      <div className={`${box} border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100`}>
        <p className="font-semibold">As notificações foram bloqueadas neste aparelho</p>
        <p>
          Para liberar: toque no cadeado ao lado do endereço do site (ou em Ajustes do celular &gt; Notificações) e permita as
          notificações. Depois volte aqui.
        </p>
      </div>
    );

  return (
    <div className={brandBox}>
      <p className="font-semibold">Receba os avisos no celular</p>
      <p>Saiba na hora quando um cliente marcar, remarcar ou desmarcar, mesmo com o app fechado.</p>
      {state === "error" && (
        <p className="text-red-700 dark:text-red-300">Não deu para ligar agora{message ? ` (${message})` : ""}. Tente de novo.</p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await enable();
          setBusy(false);
        }}
        className={`${btn} self-start`}
      >
        {busy ? "Ligando…" : "🔔 Ativar avisos neste aparelho"}
      </button>
    </div>
  );
}

const PROMPT_KEY = "agenda_avisos_depois";

/** Convite curto no topo do painel enquanto os avisos não estão ligados. */
export function PushPrompt({ publicKey }: { publicKey: string }) {
  const { state, enable } = usePush(publicKey);
  const path = usePathname();
  const [hidden, setHidden] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      setHidden(Number(localStorage.getItem(PROMPT_KEY) ?? 0) > Date.now());
    } catch {
      setHidden(false);
    }
  }, []);

  if (hidden || path.startsWith("/painel/avisos") || (state !== "off" && state !== "ios-install")) return null;

  const later = () => {
    try {
      localStorage.setItem(PROMPT_KEY, String(Date.now() + 7 * 86_400_000));
    } catch {}
    setHidden(true);
  };

  return (
    <div className={`print:hidden mb-4 ${brandBox} sm:flex-row sm:items-center sm:justify-between`}>
      <p className="min-w-0">
        <b>Ative os avisos</b> para saber na hora quando um cliente marcar ou desmarcar.
      </p>
      <div className="flex shrink-0 items-center gap-3">
        {state === "ios-install" ? (
          <Link href="/painel/avisos" className={btn}>
            Como ativar
          </Link>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await enable();
              setBusy(false);
            }}
            className={btn}
          >
            {busy ? "Ligando…" : "Ativar"}
          </button>
        )}
        <button type="button" onClick={later} className={linkBtn}>
          Agora não
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Aviso na hora com o painel aberto (sino, balão e som)
// ---------------------------------------------------------------------

type Live = { id: number; kind: string; title: string; body: string; url: string };

function beep(ctx: AudioContext | null, urgent: boolean) {
  if (!ctx) return;
  try {
    const notes = urgent ? [880, 660, 880] : [660, 880];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.connect(g);
      g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.18;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.start(t);
      o.stop(t + 0.17);
    });
  } catch {}
}

const BELL =
  "M6 8a6 6 0 1 1 12 0c0 7 3 8.5 3 8.5H3S6 15 6 8Zm4.3 12a1.94 1.94 0 0 0 3.4 0";

/** Sino com o número de avisos novos. Fica ouvindo e avisa na hora. */
export function LiveAlerts({ userId, initialUnread }: { userId: string; initialUnread: number }) {
  const [unread, setUnread] = useState(initialUnread);
  const [toasts, setToasts] = useState<Live[]>([]);
  const audio = useRef<AudioContext | null>(null);
  const router = useRouter();
  const path = usePathname();
  const pathRef = useRef(path);
  useEffect(() => {
    pathRef.current = path;
  }, [path]);

  useEffect(() => setUnread(initialUnread), [initialUnread]);
  useEffect(() => {
    if (path.startsWith("/painel/avisos")) setUnread(0);
  }, [path]);

  // o navegador só deixa tocar som depois de um toque na tela
  useEffect(() => {
    const unlock = () => {
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audio.current ??= new Ctx();
        void audio.current.resume();
      } catch {}
    };
    window.addEventListener("pointerdown", unlock);
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`avisos-${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        (payload) => {
          const n = payload.new as Live;
          setToasts((t) => [...t.filter((x) => x.id !== n.id), n].slice(-3));
          beep(audio.current, n.kind === "desmarcado");
          if (pathRef.current.startsWith("/painel/avisos")) {
            router.refresh();
          } else {
            setUnread((u) => u + 1);
            // agenda aberta: já mostra o horário novo ou o horário livre
            if (pathRef.current === "/painel" || pathRef.current.startsWith("/painel/agenda")) router.refresh();
          }
          if (n.kind !== "desmarcado") setTimeout(() => setToasts((t) => t.filter((x) => x.id !== n.id)), 10_000);
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, router]);

  return (
    <>
      <Link
        href="/painel/avisos"
        aria-label={unread ? `Avisos: ${unread} novos` : "Avisos"}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d={BELL} />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </Link>
      {toasts.length > 0 && (
        <div className="print:hidden fixed inset-x-0 top-3 z-50 flex flex-col items-center gap-2 px-3" aria-live="assertive">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`flex w-full max-w-md items-start gap-3 rounded-2xl border p-3 text-sm shadow-lg ${
                t.kind === "desmarcado"
                  ? "border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-50"
                  : "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-50"
              }`}
            >
              <Link href={t.url} onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} className="min-w-0 flex-1">
                <p className="font-semibold">{t.title}</p>
                <p className="opacity-80">{t.body}</p>
              </Link>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}
                className="-m-1 p-1 text-lg leading-none opacity-60"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

const CLIENT_KEY = "agenda_cliente_avisos_depois";

/** Central do cliente: liga as notificações de lembrete, vaga na lista de espera e cupons. */
export function ClientPushCard({ publicKey }: { publicKey: string }) {
  const { state, enable } = usePush(publicKey);
  const [hidden, setHidden] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      setHidden(Number(localStorage.getItem(CLIENT_KEY) ?? 0) > Date.now());
    } catch {
      setHidden(false);
    }
  }, []);

  if (hidden || state === "loading" || state === "on" || state === "unsupported" || state === "denied") return null;
  const later = () => {
    try {
      localStorage.setItem(CLIENT_KEY, String(Date.now() + 14 * 86_400_000));
    } catch {}
    setHidden(true);
  };

  if (state === "ios-install")
    return (
      <div className={brandBox}>
        <p className="font-semibold">🔔 Receba o lembrete do seu horário</p>
        <p>No iPhone, coloque a Central na tela de início para receber lembretes e avisos de vaga:</p>
        <IosSteps />
        <button type="button" onClick={later} className={`${linkBtn} self-start`}>
          Agora não
        </button>
      </div>
    );

  return (
    <div className={brandBox}>
      <p className="font-semibold">🔔 Receba lembretes e vagas no celular</p>
      <p>Lembrete antes do horário, aviso quando abrir vaga na lista de espera e presentes dos seus salões.</p>
      <div className="flex items-center gap-4">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await enable();
            setBusy(false);
          }}
          className={btn}
        >
          {busy ? "Ligando…" : "Ativar notificações"}
        </button>
        <button type="button" onClick={later} className={linkBtn}>
          Agora não
        </button>
      </div>
    </div>
  );
}
