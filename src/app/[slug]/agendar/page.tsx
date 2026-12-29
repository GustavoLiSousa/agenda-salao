import Link from "next/link";
import { salonFeatures } from "@/lib/plan-public";
import { bookingOpen } from "@/lib/access";
import { BookingUnavailable } from "@/components/booking-unavailable";
import { accountPhone, cleanPhone } from "@/lib/phone";
import { notFound, redirect } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { readGuest } from "@/lib/guest";
import type { Professional, Salon, Service } from "@/lib/types";
import { BookingFlow } from "./booking-flow";

export const dynamic = "force-dynamic";

type Reschedule = { status: string; service_id: string; professional_id: string };

export default async function AgendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ servico?: string; profissional?: string; remarcar?: string; combo?: string; dia?: string }>;
}) {
  const { slug } = await params;
  const { servico, profissional, remarcar, combo, dia } = await searchParams;
  if (!isSupabaseConfigured()) notFound();

  const supabase = await createClient();
  const { data: salon } = await supabase.from("salons").select("*").eq("slug", slug).maybeSingle<Salon>();
  if (!salon) notFound();

  // Para agendar é preciso entrar na conta (inclusive quando a pessoa abre
  // pelo atalho do salão no celular). Só remarcar pelo link do agendamento
  // continua sem login, porque o link já identifica o horário.
  // Exceção: o salão que ligou "agendar sem login" em Ajustes aceita só
  // nome e WhatsApp, sem conta.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  let reschedule: Reschedule | null = null;
  if (remarcar) {
    const { data } = await supabase.rpc("appointment_by_token", { p_token: remarcar }).maybeSingle<Reschedule>();
    if (data?.status === "confirmed") reschedule = data;
  }
  if (!reschedule && !(await bookingOpen(salon.id))) return <BookingUnavailable salon={salon} />;
  const guest = !user && !reschedule && salon.guest_booking === true;
  if (!user && !reschedule && !guest) {
    const back = new URLSearchParams();
    if (servico) back.set("servico", servico);
    if (profissional) back.set("profissional", profissional);
    const here = `/${salon.slug}/agendar${back.size ? `?${back}` : ""}`;
    redirect(`/entrar?aba=cliente&next=${encodeURIComponent(here)}`);
  }

  const has = await salonFeatures(salon.id);
  const waitFeature = has("lista_espera");
  const comboFeature = has("multi_servicos");
  const [{ data: services }, { data: professionalsData }] = await Promise.all([
    supabase
      .from("services")
      .select("*")
      .eq("salon_id", salon.id)
      .eq("active", true)
      .order("sort_order")
      .order("name")
      .returns<Service[]>(),
    supabase
      .rpc("public_professionals", { p_salon: salon.id })
      .returns<Professional>(),
  ]);
  const professionals = professionalsData as unknown as Professional[] | null;
  const proIds = (professionals ?? []).map((p) => p.id);
  const { data: links } = proIds.length
    ? await supabase
        .from("professional_services")
        .select("professional_id, service_id, price_cents, duration_min")
        .in("professional_id", proIds)
    : { data: [] };

  // cliente com a conta aberta: nome e telefone já preenchidos
  let me: { name: string | null; phone: string } | null = null;
  let lockedPhone = "";
  if (user) {
    const { data: rows } = await supabase
      .from("clients")
      .select("name, phone, salon_id")
      .eq("user_id", user.id)
      .limit(20)
      .returns<{ name: string | null; phone: string; salon_id: string }[]>();
    const here = (rows ?? []).find((r) => r.salon_id === salon.id);
    const other = rows?.[0];
    // o nome do perfil da conta vale mais que o nome antigo guardado no salão;
    // o telefone é SEMPRE o WhatsApp da conta logada (nunca o de outro cadastro)
    const metaName = user.user_metadata?.name ? String(user.user_metadata.name) : null;
    const metaPhone = accountPhone(user.user_metadata) ?? "";
    const phone = metaPhone || (here ? cleanPhone(here.phone) : cleanPhone(other?.phone));
    if (metaPhone) lockedPhone = metaPhone;
    const name = metaName ?? (here ?? other)?.name ?? null;
    if (name || phone) me = { name, phone };
  } else if (guest) {
    // já agendou neste aparelho sem conta: preenche nome e WhatsApp sozinho
    const saved = await readGuest();
    if (saved) me = { name: saved.name || null, phone: saved.phone };
  }
  const here = `/${salon.slug}/agendar${servico ? `?servico=${servico}` : ""}`;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-6 px-5 py-6">
      <div>
        <div className="flex items-center justify-between gap-3">
          <Link
            href={`/${salon.slug}?pagina=1`}
            className="text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
          >
            ‹ {salon.name}
          </Link>
          {user && (
            <Link
              href="/minha-conta"
              className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-300"
            >
              Meus horários
            </Link>
          )}
          {guest && (
            <Link
              href={`/entrar?aba=cliente&next=${encodeURIComponent(here)}`}
              className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-300"
            >
              Já tenho conta
            </Link>
          )}
        </div>
        <h1 className="mt-1 font-display text-3xl font-semibold">
          {reschedule ? "Remarcar horário" : "Agendar horário"}
        </h1>
        {guest && (
          <p className="mt-1 text-sm text-stone-500">
            Sem cadastro: escolha o serviço, o profissional e o horário. No fim pedimos só seu nome e WhatsApp.
          </p>
        )}
      </div>
      <BookingFlow
        salon={{ id: salon.id, slug: salon.slug, name: salon.name, timezone: salon.timezone }}
        services={
          has("preparo_previo")
            ? (services ?? [])
            : (services ?? []).map((sv) => ({ ...sv, prep_notes: null, prep_confirm: false }))
        }
        professionals={professionals ?? []}
        links={links ?? []}
        initialService={reschedule?.service_id ?? servico ?? null}
        initialProfessional={reschedule?.professional_id ?? profissional ?? null}
        rescheduleToken={reschedule ? remarcar! : null}
        initialName={me?.name ?? ""}
        initialPhone={me?.phone ?? ""}
        accountPhone={lockedPhone || undefined}
        initialCombo={comboFeature && combo === "1"}
        comboEnabled={comboFeature}
        initialDay={dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : null}
        waitlistEnabled={salon.auto_waitlist === true && waitFeature}
      />
      {!reschedule && (salon.party_max ?? 0) > 0 && (
        <Link
          href={`/${salon.slug}/assistente`}
          className="rounded-2xl border border-dashed border-brand-400 p-4 text-center text-sm text-brand-800 transition hover:border-brand-600 dark:border-brand-700 dark:text-brand-200"
        >
          👨‍👦 Vai marcar também para outra pessoa (filho, esposa, amigo)?{" "}
          <b className="underline">Use o passo a passo</b>: lá dá para marcar todos de uma vez.
        </Link>
      )}
    </main>
  );
}
