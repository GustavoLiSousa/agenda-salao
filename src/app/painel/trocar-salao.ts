"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SALON_COOKIE, requireUser } from "@/lib/session";

/** Troca o salão em uso (para quem é dono ou trabalha em mais de um). */
export async function switchSalon(formData: FormData) {
  const { memberships } = await requireUser();
  const id = String(formData.get("salon_id") ?? "");
  if (memberships.some((m) => m.salon.id === id)) {
    (await cookies()).set(SALON_COOKIE, id, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
  }
  redirect("/painel");
}
