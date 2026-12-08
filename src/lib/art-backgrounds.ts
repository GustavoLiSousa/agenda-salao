import type { SupabaseClient } from "@supabase/supabase-js";

/** Pasta (dentro do bucket "imagens") com as fotos de fundo das artes do salão. */
export const artFolder = (salonId: string) => `${salonId}/arte`;

/** Nome de arquivo aceito como fundo (evita apontar para fora da pasta do salão). */
export function isArtFileName(name: string | null | undefined): name is string {
  return !!name && /^[\w-]{1,80}\.(jpg|jpeg|png)$/i.test(name);
}

export function artBackgroundUrl(supabase: SupabaseClient, salonId: string, name: string) {
  return supabase.storage.from("imagens").getPublicUrl(`${artFolder(salonId)}/${name}`).data.publicUrl;
}

/** Fotos de fundo já enviadas pelo salão, mais novas primeiro. */
export async function listArtBackgrounds(supabase: SupabaseClient, salonId: string) {
  const { data } = await supabase.storage
    .from("imagens")
    .list(artFolder(salonId), { limit: 30, sortBy: { column: "created_at", order: "desc" } });
  return (data ?? [])
    .filter((f) => isArtFileName(f.name))
    .map((f) => ({ name: f.name, url: artBackgroundUrl(supabase, salonId, f.name) }));
}
