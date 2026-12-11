"use client";

import { useEffect } from "react";

/** Guarda no navegador de quem o dono escolheu ver no Início (salão todo, ele mesmo ou um profissional). */
export function RememberView({ value, name = "painel_ver" }: { value: string; name?: string }) {
  useEffect(() => {
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  }, [name, value]);
  return null;
}
