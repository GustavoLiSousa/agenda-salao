import Link from "next/link";
import { paymentLine, type SalonExtras } from "@/lib/amenities";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { Card, GhostButton, Notice } from "@/components/ui";
import { calendarEventFor, getAppointmentByToken } from "@/lib/appointment";
import { googleCalendarUrl } from "@/lib/calendar";
import { formatDuration, formatPrice, whatsappLink } from "@/lib/format";
import { formatLongDate, formatTime } from "@/lib/time";
import { claimTokens } from "@/lib/client-area";
import { createClient } from "@/lib/supabase/server";
import { cancelAction, confirmAction } from "./actions";
import { ReviewForm } from "./review-form";
import { Stars } from "@/components/stars";
import { PrepNotes } from "@/components/prep-notes";
import { salonFeatures } from "@/lib/plan-public";

export const dynamic = "force-dynamic";
export const metadata = { title: "Seu agendamento", robots: { index: false } };

const STATUS: Record<string, string> = {
  confirmed: "Confirmado",
  completed: "Atendido",
  cancelled: "Desmarcado",
  no_show: "Não compareceu",
};

export default async function AgendamentoPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; token: string }>;
  searchParams: Promise<{
    novo?: string;
    remarcado?: string;
    desmarcado?: string;
    erro?: string;
    desmarcar?: string;
    avaliado?: string;
    lembrete?: string;
    confirmado?: string;
  }>;
}) {
  const { slug, token } = await params;
  const q = await searchParams;
  const a = await getAppointmentByToken(token);
  if (!a || a.salon_slug !== slug) notFound();

  // com a conta aberta, este horário passa a aparecer em "Meus agendamentos"
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) await claimTokens(supabase, [token]);
  const myArea = `/minha-conta?salao=${slug}`;
  const { data: review } =
    a.status === "completed"
      ? await supabase
          .rpc("review_by_token", { p_token: token })
          .maybeSingle<{ salon_rating: number; professional_rating: number; comment: string | null; reply: string | null }>()
      : { data: null };
  // presença confirmada pelo lembrete e link do Google do salão (só existem depois do SQL das automações)
  const [{ data: confirmedAt }, { data: salonExtra }] = await Promise.all([
    supabase.rpc("confirmation_by_token", { p_token: token }),
    supabase
      .from("salons")
      .select("*")
      .eq("slug", slug)
      .maybeSingle<{ id: string; google_review_url?: string | null } & SalonExtras>(),
  ]);
  const has = salonExtra ? await salonFeatures(salonExtra.id) : () => true;
  const googleUrl = salonExtra?.google_review_url ?? null;
  const payLine = salonExtra ? paymentLine(salonExtra) : null;
  // avaliar é o recurso Avaliações (ou a Pesquisa de satisfação, que chega neste link)
  const canReview = (has("avaliacoes") || has("nps")) && a.status === "completed" && !review && new Date(a.starts_at).getTime() > Date.now() - 60 * 86_400_000;
  // outros serviços da mesma visita (combo) e orientações de preparo
  const { data: visitData } = await supabase.rpc("visit_by_token", { p_token: token });
  const visit = (visitData ?? []) as {
    manage_token: string;
    status: string;
    starts_at: string;
    ends_at: string;
    service_name: string;
    professional_name: string;
    prep_notes: string | null;
    prep_confirm: boolean;
    /** pai marcou para o filho: para quem é o horário (vazio = quem marcou) */
    for_name?: string | null;
  }[];
  const others = visit.filter((v) => v.manage_token !== token);
  const forThis = visit.find((v) => v.manage_token === token)?.for_name ?? null;
  const whoOf = (v: (typeof visit)[number]) => (v.for_name ? ` (${v.for_name})` : "");
  const loginHref = `/minha-conta/entrar?next=${encodeURIComponent(`${myArea}&vincular=${token}`)}`;

  const tz = a.salon_timezone;
  const when = `${formatLongDate(a.starts_at, tz)} às ${formatTime(a.starts_at, tz)}`;
  const minutes = Math.round((new Date(a.ends_at).getTime() - new Date(a.starts_at).getTime()) / 60000);
  const active = a.status === "confirmed" && new Date(a.starts_at) > new Date();
  const canChange =
    active && new Date(a.starts_at).getTime() - Date.now() >= a.cancel_min_hours * 3_600_000;

  const msgSalon = whatsappLink(
    a.salon_whatsapp,
    `Olá! Sou ${a.client_name ?? "cliente"}. Sobre meu horário de ${a.service_name} com ${a.professional_name} em ${when}.`,
  );

  // Agendou sem conta: botão para avisar o salão pelo WhatsApp do próprio
  // cliente (sem API, custo zero). A mensagem leva o link do agendamento,
  // então ele fica guardado na conversa para remarcar ou desmarcar depois.
  let notifySalon: string | null = null;
  if (q.novo && !user && a.salon_whatsapp && a.status === "confirmed") {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? "https";
    const link = host ? `${proto}://${host}/${slug}/agendamento/${token}` : "";
    const what =
      visit.length > 1
        ? `${formatLongDate(a.starts_at, tz)}: ${visit
            .filter((v) => v.status === "confirmed")
            .map((v) => `${formatTime(v.starts_at, tz)} ${v.service_name}${whoOf(v)} com ${v.professional_name}`)
            .join("; ")}`
        : `${a.service_name} com ${a.professional_name}, ${when}`;
    notifySalon = whatsappLink(
      a.salon_whatsapp,
      `Olá! Acabei de agendar pelo link: ${what}.\nNome: ${a.client_name ?? ""}${link ? `\nMeu agendamento: ${link}` : ""}`,
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-4 px-5 py-6">
      <Link href={`/${slug}?pagina=1`} className="text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100">
        ‹ {a.salon_name}
      </Link>

      {q.novo && (
        <Notice>
          Horário marcado! Guarde este link: é por ele que você vê, remarca ou desmarca o seu horário.
        </Notice>
      )}
      {notifySalon && (
        <a
          href={notifySalon}
          target="_blank"
          rel="noreferrer"
          className="flex flex-col gap-0.5 rounded-2xl bg-[#1f9d55] p-4 text-center text-white transition hover:bg-[#188247]"
        >
          <span className="text-lg font-semibold">Avisar o salão no WhatsApp</span>
          <span className="text-sm opacity-90">Abre seu WhatsApp com a mensagem pronta. É só tocar em enviar.</span>
        </a>
      )}
      {q.remarcado && <Notice>Horário remarcado com sucesso!</Notice>}
      {q.desmarcado && <Notice>Horário desmarcado. Esperamos você em outra hora!</Notice>}
      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {q.confirmado && <Notice kind="success">Presença confirmada! Te esperamos.</Notice>}

      <Card className="flex flex-col gap-1">
        <p className={`text-xs font-semibold uppercase tracking-[0.2em] ${a.status === "confirmed" ? "text-emerald-600" : "text-stone-500"}`}>
          {STATUS[a.status] ?? a.status}
        </p>
        <h1 className="font-display text-3xl font-semibold">{a.service_name}</h1>
        {forThis && <p className="text-sm font-medium text-brand-700 dark:text-brand-300">Para {forThis}</p>}
        <div className="my-2 h-px bg-stone-100 dark:bg-stone-800" />
        <p className="text-lg font-medium first-letter:uppercase">{when}</p>
        <p className="text-sm text-stone-500">
          Com {a.professional_name} · {formatDuration(minutes)} · {formatPrice(a.price_cents)}
        </p>
        {a.salon_address && <p className="text-sm text-stone-500">{a.salon_address}</p>}
        {payLine && <p className="text-sm text-stone-500">💳 Pagamento no salão: {payLine}</p>}
      </Card>

      {others.length > 0 && (
        <Card className="flex flex-col gap-2">
          <h2 className="font-display text-lg font-semibold">Sua visita completa</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {visit.map((v) => (
              <li key={v.manage_token} className={v.status === "cancelled" ? "text-stone-400 line-through" : ""}>
                {v.manage_token === token ? (
                  <span className="font-medium">
                    {formatTime(v.starts_at, tz)} {v.service_name}
                    {whoOf(v)} com {v.professional_name} (este)
                  </span>
                ) : (
                  <Link href={`/${slug}/agendamento/${v.manage_token}`} className="hover:underline">
                    {formatTime(v.starts_at, tz)} {v.service_name}
                    {whoOf(v)} com {v.professional_name} ›
                  </Link>
                )}
              </li>
            ))}
          </ul>
          <p className="text-xs text-stone-500">Cada serviço pode ser remarcado ou desmarcado pelo seu próprio link.</p>
        </Card>
      )}

      {active && has("preparo_previo") && (
        <PrepNotes
          items={visit
            .filter((v) => v.status === "confirmed")
            .map((v) => ({ name: v.service_name, prep_notes: v.prep_notes }))}
        />
      )}

      {active && !confirmedAt && has("confirmacao_ativa") && (q.lembrete || new Date(a.starts_at).getTime() - Date.now() < 48 * 3_600_000) && (
        <Card className="flex flex-col gap-3 border-brand-300 dark:border-brand-800">
          <div>
            <h2 className="font-display text-xl font-semibold">Você vem?</h2>
            <p className="text-sm text-stone-500">
              Confirme para o salão segurar o seu horário.{canChange ? " Se não puder, remarque aqui mesmo." : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <form action={confirmAction}>
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="token" value={token} />
              <button className="rounded-xl bg-emerald-600 px-5 py-3 font-semibold text-white transition hover:bg-emerald-700">
                ✓ Confirmar presença
              </button>
            </form>
            {canChange && (
              <Link
                href={`/${slug}/agendar?remarcar=${token}`}
                className="rounded-xl border border-stone-300 px-5 py-3 font-semibold dark:border-stone-700"
              >
                Reagendar
              </Link>
            )}
          </div>
        </Card>
      )}
      {active && !!confirmedAt && !q.confirmado && (
        <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">✓ Presença confirmada</p>
      )}

      {active && (
        <div className="flex flex-col gap-2">
          {has("lembretes") && (
          <>
          <a
            href={googleCalendarUrl(calendarEventFor(a))}
            target="_blank"
            rel="noreferrer"
            className="rounded-2xl bg-stone-900 p-4 text-center font-semibold text-white transition hover:bg-stone-800 dark:bg-stone-100 dark:text-stone-900"
          >
            Salvar no Google Agenda
          </a>
          <a
            href={`/api/ics/${token}`}
            className="rounded-2xl border border-stone-300 bg-white p-4 text-center font-semibold text-stone-800 transition hover:border-stone-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
          >
            Salvar na agenda do celular (com lembrete)
          </a>
          </>
          )}
          {a.salon_whatsapp && (
            <a
              href={msgSalon}
              target="_blank"
              rel="noreferrer"
              className="rounded-2xl bg-[#1f9d55] p-4 text-center font-semibold text-white transition hover:bg-[#188247]"
            >
              Falar com o salão no WhatsApp
            </a>
          )}
        </div>
      )}

      {canChange && (
        <Card className="flex flex-col gap-3">
          <p className="text-sm text-stone-500">
            Precisa mudar? Dá para remarcar ou desmarcar por aqui até {a.cancel_min_hours}h antes do horário.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/${slug}/agendar?remarcar=${token}`}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium dark:border-stone-700"
            >
              Remarcar
            </Link>
            {q.desmarcar ? (
              <form action={cancelAction} className="flex items-center gap-2">
                <input type="hidden" name="slug" value={slug} />
                <input type="hidden" name="token" value={token} />
                <GhostButton className="border-red-400 text-red-600">Sim, desmarcar</GhostButton>
                <Link href={`/${slug}/agendamento/${token}`} className="text-sm text-stone-500">
                  Não
                </Link>
              </form>
            ) : (
              <Link
                href={`/${slug}/agendamento/${token}?desmarcar=1`}
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-red-600 dark:border-stone-700"
              >
                Desmarcar
              </Link>
            )}
          </div>
        </Card>
      )}
      {active && !canChange && (
        <p className="text-sm text-stone-500">
          Para mudar este horário agora, fale com o salão pelo WhatsApp.
        </p>
      )}

      {canReview && (
        <Card id="avaliar" className="flex scroll-mt-4 flex-col gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">Como foi o atendimento?</h2>
            <p className="text-sm text-stone-500">Sua avaliação ajuda o salão e outros clientes.</p>
          </div>
          <ReviewForm slug={slug} token={token} professionalName={a.professional_name} salonName={a.salon_name} />
        </Card>
      )}
      {review && (
        <Card id="avaliar" className="flex flex-col gap-2">
          {q.avaliado && <Notice kind="success">Obrigado pela avaliação!</Notice>}
          <p className="text-sm">
            {a.professional_name}: <Stars value={review.professional_rating} /> · Salão: <Stars value={review.salon_rating} />
          </p>
          {review.comment && <p className="text-sm text-stone-600 dark:text-stone-300">“{review.comment}”</p>}
          {review.salon_rating === 5 && googleUrl && (
            <a
              href={googleUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-xl bg-stone-900 p-3 text-center text-sm font-semibold text-white dark:bg-stone-100 dark:text-stone-900"
            >
              Que bom que gostou! Conte isso no Google ⭐
            </a>
          )}
          {review.salon_rating <= 3 && q.avaliado && (
            <p className="text-sm text-stone-500">Sentimos muito. O dono do salão já foi avisado e deve falar com você.</p>
          )}
          {review.reply && (
            <p className="rounded-xl bg-stone-50 p-3 text-sm dark:bg-stone-800">
              <b>Resposta do salão:</b> {review.reply}
            </p>
          )}
        </Card>
      )}

      <Link
        href={user ? myArea : loginHref}
        className="rounded-2xl border border-stone-200/80 bg-white p-4 text-sm dark:border-stone-800 dark:bg-stone-900"
      >
        <span className="block font-semibold">{user ? "Ver todos os meus agendamentos" : "Guardar na minha conta"}</span>
        <span className="block text-stone-500">
          {user
            ? "Seus horários em todos os salões, num lugar só."
            : "Entre com Google ou e-mail para ver, remarcar e desmarcar seus horários sem precisar deste link."}
        </span>
      </Link>

      {!active && (
        <Link
          href={`/${slug}/agendar`}
          className="rounded-2xl bg-stone-900 p-4 text-center font-semibold text-white transition hover:bg-stone-800 dark:bg-stone-100 dark:text-stone-900"
        >
          Agendar outro horário
        </Link>
      )}
    </main>
  );
}
