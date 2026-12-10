"use client";

import { useEffect } from "react";

/** Guarda no navegador de quem o dono escolheu ver no Início (salão todo, ele mesmo ou um profissional). */
export function RememberView({ value }: { value: string }) {
  useEffect(() => {
    document.cookie = `painel_ver=${encodeURIComponent(value)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  }, [value]);
  return null;
}
