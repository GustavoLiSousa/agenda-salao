"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { deliverAll } from "@/lib/automations";
import { requireUser } from "@/lib/session";

/** Manda um aviso de teste para a própria pessoa (painel e celular). */
export async function sendTest() {
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("send_test_notification");
  if (error) redirect(`/painel/avisos?erro=${encodeURIComponent(error.message)}`);
  after(deliverAll);
  redirect("/painel/avisos?teste=1");
}
