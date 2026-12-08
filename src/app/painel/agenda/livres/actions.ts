"use server";

import { revalidatePath } from "next/cache";
import { requireSalon } from "@/lib/session";
import { uploadImage } from "@/lib/upload";
import { artFolder, isArtFileName } from "@/lib/art-backgrounds";

type Result = { ok: true; name: string } | { ok: false; error: string };

/** Envia uma foto de fundo para as artes de horários livres (só o dono). */
export async function uploadArtBackground(formData: FormData): Promise<Result> {
  const { supabase, membership } = await requireSalon();
  if (membership.role !== "owner") return { ok: false, error: "Só o dono do salão pode enviar fotos de fundo." };
  const file = formData.get("foto");
  if (file instanceof File && file.type === "image/webp")
    return { ok: false, error: "Use uma foto JPG ou PNG." };
  try {
    const url = await uploadImage(supabase, membership.salon.id, file, "arte");
    if (!url) return { ok: false, error: "Escolha uma foto." };
    revalidatePath("/painel/agenda/livres");
    return { ok: true, name: url.split("/").pop()! };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Apaga uma foto de fundo enviada antes (só o dono). */
export async function deleteArtBackground(name: string): Promise<Result> {
  const { supabase, membership } = await requireSalon();
  if (membership.role !== "owner") return { ok: false, error: "Só o dono do salão pode apagar fotos de fundo." };
  if (!isArtFileName(name)) return { ok: false, error: "Foto inválida." };
  const { error } = await supabase.storage.from("imagens").remove([`${artFolder(membership.salon.id)}/${name}`]);
  if (error) return { ok: false, error: `Não foi possível apagar: ${error.message}` };
  revalidatePath("/painel/agenda/livres");
  return { ok: true, name };
}
