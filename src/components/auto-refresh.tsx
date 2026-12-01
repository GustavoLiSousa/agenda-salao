"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Atualiza a página sozinha (números em tempo real) e quando o app volta para a tela. */
export function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  const [at, setAt] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => {
      router.refresh();
      setAt(new Date());
    };
    const t = setInterval(refresh, seconds * 1000);
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, seconds]);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-stone-500" suppressHydrationWarning>
      <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
      Ao vivo · atualizado às {at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
    </span>
  );
}
