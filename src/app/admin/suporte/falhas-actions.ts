"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/session";

/** Marca uma falha como resolvida (ou reabre). */
export async function toggleResolved(formData: FormData) {
  const { supabase } = await requireAdmin();
  const resolved = formData.get("resolved") === "1";
  await supabase
    .from("app_errors")
    .update({ resolved_at: resolved ? new Date().toISOString() : null })
    .eq("id", Number(formData.get("id")));
  revalidatePath("/admin", "layout");
  redirect(`/admin/suporte?tipo=falha${formData.get("ver") === "todas" ? "&ver=todos" : ""}`);
}
