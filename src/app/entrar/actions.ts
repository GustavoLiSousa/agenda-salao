"use server";

import { forgetDeviceBookings } from "@/lib/client-area";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  await forgetDeviceBookings();
  redirect("/entrar");
}
