import { redirect } from "next/navigation";

/** Falhas agora ficam dentro de Suporte. */
export default function AdminFalhas() {
  redirect("/admin/suporte?tipo=falha");
}
