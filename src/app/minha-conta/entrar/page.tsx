import { redirect } from "next/navigation";
import { safeNext } from "@/lib/client-area";

export const dynamic = "force-dynamic";

// A entrada fica na tela única de login.
export default async function ClientLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; erro?: string }>;
}) {
  const q = await searchParams;
  const params = new URLSearchParams();
  const next = safeNext(q.next, "");
  if (next) params.set("next", next);
  if (q.erro) params.set("erro", q.erro);
  redirect(`/entrar?${params}`);
}
