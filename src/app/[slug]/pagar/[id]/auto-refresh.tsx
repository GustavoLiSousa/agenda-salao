"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Enquanto espera o PIX, confere a cada 5 s (por até 20 min). */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const started = Date.now();
    const t = setInterval(() => {
      if (Date.now() - started > 20 * 60_000) return clearInterval(t);
      if (document.visibilityState === "visible") router.refresh();
    }, 5000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}
