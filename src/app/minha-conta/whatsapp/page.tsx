import { redirect } from "next/navigation";
import { accountPhone } from "@/lib/phone";
import { safeNext } from "@/lib/client-area";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { clientSignOut } from "../actions";
import { PhoneForm } from "./form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Seu WhatsApp", robots: { index: false } };

// Toda conta de cliente precisa de um WhatsApp: é por ele que o salão
// reconhece o cliente. Contas antigas sem número param aqui no próximo acesso.
export default async function WhatsappPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const raw = safeNext((await searchParams).next);
  // nunca voltar para esta mesma tela
  const next = raw.startsWith("/minha-conta/whatsapp") ? "/minha-conta" : raw;
  if (!isSupabaseConfigured()) redirect("/");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/minha-conta/entrar?next=${encodeURIComponent(next)}`);
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  if (accountPhone(meta)) redirect(next);
  const name = String(meta.full_name ?? meta.name ?? "").trim();

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-5 py-8">
      <div>
        <h1 className="font-display text-3xl font-semibold">Qual é o seu WhatsApp?</h1>
        <p className="mt-1 text-sm text-stone-500">
          O salão usa esse número para te reconhecer, confirmar seus horários e falar com você. Só falta isso para
          terminar seu cadastro.
        </p>
      </div>
      <PhoneForm next={next} name={name} />
      <form action={clientSignOut} className="text-center text-xs text-stone-500">
        Entrou com a conta errada?{" "}
        <button className="underline underline-offset-4 hover:text-stone-900 dark:hover:text-stone-100">Sair</button>
      </form>
    </main>
  );
}
