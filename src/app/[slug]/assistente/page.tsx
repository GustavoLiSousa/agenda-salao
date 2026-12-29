import Link from "next/link";
import { bookingOpen } from "@/lib/access";
import { BookingUnavailable } from "@/components/booking-unavailable";
import { salonHasFeature } from "@/lib/plan-public";
import { notFound, redirect } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { assistantConfigured, salonHasAssistant } from "@/lib/assistant";
import { AssistantModes } from "./modes";
import { vapidPublicKey } from "@/lib/push";
import { readGuest } from "@/lib/guest";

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
    .select("*")
    .eq("slug", slug)
    .maybeSingle<{
      id: string;
      slug: string;
      name: string;
      logo_url: string | null;
      whatsapp?: string | null;
      guest_booking?: boolean;
      auto_waitlist?: boolean;
    }>();
  if (!salon) notFound();
  if (!(await bookingOpen(salon.id))) return <BookingUnavailable salon={salon} />;

  // Sempre com a conta aberta: o link costuma chegar pelo WhatsApp
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user && salon.guest_booking !== true) {
    redirect(`/entrar?aba=cliente&next=${encodeURIComponent(`/${salon.slug}/assistente`)}`);
  }

  // Salão que aceita agendar sem login: o mesmo passo a passo, sem conta.
  // No fim pede nome e WhatsApp (ou usa os que ficaram neste aparelho).
  // Lista de espera no dia cheio, com ou sem conta. O aviso vai pelo celular
  // (quem tem conta), pelo WhatsApp automático (quando o salão conecta) ou o
  // salão manda à mão pela Agenda.
  const waitlistOn = salon.auto_waitlist !== false && (await salonHasFeature(supabase, salon.id, "lista_espera"));

  if (!user) {
    const saved = await readGuest();
    return (
      <AssistantShell salon={salon} guest>
        <AssistantModes
          ai={false}
          pushKey=""
          slug={salon.slug}
          salonName={salon.name}
          firstName={saved?.name || null}
          askPhone={!saved}
          initialPhone={saved?.phone ?? ""}
          waitlist={waitlistOn}
          guest
        />
      </AssistantShell>
    );
  }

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
    <AssistantShell salon={salon}>
      <AssistantModes ai={available} pushKey={vapidPublicKey()} slug={salon.slug} salonName={salon.name} firstName={firstName} askPhone={!hasPhone} waitlist={waitlistOn} />
    </AssistantShell>
  );
}

function AssistantShell({
  salon,
  guest,
  children,
}: {
  salon: { slug: string; name: string; logo_url: string | null };
  guest?: boolean;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex h-dvh max-w-md flex-col px-4 pt-4">
      <header className="flex items-center justify-between gap-3 pb-3">
        <Link
          href={`/${salon.slug}?pagina=1`}
          className="text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
        >
          ‹ {salon.name}
        </Link>
        <Link
          href={guest ? `/entrar?aba=cliente&next=${encodeURIComponent(`/${salon.slug}/assistente`)}` : "/minha-conta"}
          className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-300"
        >
          {guest ? "Já tenho conta" : "Meus horários"}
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
          <h1 className="truncate font-display text-xl font-semibold">{salon.name}</h1>
          <p className="text-xs text-stone-500">Marque seu horário em poucos toques</p>
        </div>
      </div>
      {children}
    </main>
  );
}
