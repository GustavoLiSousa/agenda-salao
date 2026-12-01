import { cache } from "react";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import type { CSSProperties } from "react";

/** Cor no formato #rrggbb (minúscula) ou null. */
export function parseHex(raw: FormDataEntryValue | string | null | undefined) {
  const s = String(raw ?? "").trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(s) ? s : null;
}

const STEPS: Record<number, string> = {
  50: "white 92%",
  100: "white 84%",
  200: "white 68%",
  300: "white 45%",
  400: "white 22%",
  500: "white 0%",
  600: "black 15%",
  700: "black 30%",
  800: "black 45%",
  900: "black 58%",
  950: "black 72%",
};

/**
 * Troca a paleta "brand" do site pela cor do salão, só dentro do elemento que
 * receber este estilo. Tudo que usa as classes brand-* passa a ter a cor do salão.
 */
export function brandStyle(color: string | null | undefined, color2?: string | null): CSSProperties | undefined {
  const c = parseHex(color);
  if (!c) return undefined;
  const vars: Record<string, string> = { "--salon-color": c, "--salon-color-2": parseHex(color2) ?? c };
  for (const [step, mix] of Object.entries(STEPS)) {
    vars[`--color-brand-${step}`] = mix.endsWith(" 0%") ? c : `color-mix(in oklab, ${c}, ${mix})`;
  }
  return vars as CSSProperties;
}

export type SalonBrand = {
  brand_color: string | null;
  brand_color_2: string | null;
  hide_platform_brand: boolean;
  welcome_text: string | null;
};

/** Marca do salão, só quando o plano dele libera (senão, null). Uma vez por requisição. */
export const getSalonBrand = cache(async (slug: string): Promise<SalonBrand | null> => {
  if (!isSupabaseConfigured() || !/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("salon_brand", { p_slug: slug }).maybeSingle<SalonBrand>();
  return data ?? null;
});
