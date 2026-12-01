import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { LinkButton } from "@/components/ui";
import { assistantConfigured, salonHasAssistant } from "@/lib/assistant";
import { AssistantChat } from "./chat";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!isSupabaseConfigured()) return {};
  const supabase = await createClient();
  const { data } = await supabase.from("salons").select("name").eq("slug", slug).maybeSingle<{ name: string }>();
  return data ? { title: `Assistente · ${data.name}` } : {};
}

export default async function AssistentePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!isSupabaseConfigured()) notFound();
  const supabase = await createClient();
  const { data: salon } = await supabase
    .from("salons")
    .select("id, slug, name, logo_url")
    .eq("slug", slug)
    .maybeSingle<{ id: string; slug: string; name: string; logo_url: string | null }>();
  if (!salon) notFound();

  // Sempre com a conta aberta: o link costuma chegar pelo WhatsApp
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/entrar?aba=cliente&next=${encodeURIComponent(`/${salon.slug}/assistente`)}`);

  const available = assistantConfigured() && (await salonHasAssistant(supabase, salon.id));

  // telefone que já temos: se faltar, o cartão de confirmação pede
  const metaPhone = user.user_metadata?.phone ? String(user.user_metadata.phone) : "";
  let hasPhone = metaPhone.replace(/\D/g, "").length >= 10;
  if (!hasPhone) {
    const { data: rows } = await supabase.from("clients").select("phone").eq("user_id", user.id).limit(1);
    hasPhone = Boolean(rows?.length);
  }
  const firstName = String(user.user_metadata?.name ?? "").trim().split(/\s+/)[0] || null;

  return (
    <main className="mx-auto flex h-dvh max-w-md flex-col px-4 pt-4">
      <header className="flex items-center justify-between gap-3 pb-3">
        <Link
          href={`/${salon.slug}`}
          className="text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
        >
          ‹ {salon.name}
        </Link>
        <Link href="/minha-conta" className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-300">
          Meus horários
        </Link>
      </header>
      <div className="flex items-center gap-3 border-b border-stone-200 pb-3 dark:border-stone-800">
        {salon.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={salon.logo_url} alt="" className="h-11 w-11 rounded-full object-cover" />
        ) : (
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-600 to-orange-400 text-lg text-white">
            ✨
          </span>
        )}
        <div className="min-w-0">
          <h1 className="truncate font-display text-xl font-semibold">Assistente do {salon.name}</h1>
          <p className="text-xs text-stone-500">Marca seu horário em poucos minutos</p>
        </div>
      </div>

      {available ? (
        <AssistantChat slug={salon.slug} salonName={salon.name} firstName={firstName} askPhone={!hasPhone} />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <p className="text-stone-600 dark:text-stone-300">
            O assistente deste salão ainda não está disponível. Você pode marcar pela tela de agendamento.
          </p>
          <LinkButton href={`/${salon.slug}/agendar`}>Agendar horário</LinkButton>
        </div>
      )}
    </main>
  );
}
