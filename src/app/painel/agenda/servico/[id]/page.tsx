import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, Notice } from "@/components/ui";
import { formatPrice } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireSalon } from "@/lib/session";
import { dayKey, formatTime } from "@/lib/time";
import { removeAddedService } from "../../actions";
import { AddServiceForm } from "./form";
import { orderLikeClient } from "@/lib/service-order";

export const metadata = { title: "Acrescentar serviço | Agenda Inteligente" };

type Appt = {
  id: string;
  salon_id: string;
  professional_id: string;
  client_id: string;
  service_id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  price_cents: number;
  client: { name: string | null } | null;
  service: { name: string } | null;
  professional: { name: string } | null;
};
type Extra = { id: string; starts_at: string; ends_at: string; price_cents: number; extra_inside: boolean; service: { name: string } | null };

const SEL =
  "id, salon_id, professional_id, client_id, service_id, starts_at, ends_at, status, price_cents, client:clients(name), service:services(name), professional:professionals(name)";

export default async function AcrescentarServicoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ volta?: string; erro?: string; ok?: string }>;
}) {
  const { id } = await params;
  const q = await searchParams;
  const { supabase, membership } = await requireSalon();
  const salon = membership.salon;
  const tz = salon.timezone;
  const returnTo = q.volta?.startsWith("/painel/agenda") ? q.volta : "/painel/agenda";
  const here = `/painel/agenda/servico/${id}?volta=${encodeURIComponent(returnTo)}`;
  const showMoney = can(membership, "faturamento");
  const allowed = can(membership, "acrescentar_servico");

  const { data: appt } = await supabase.from("appointments").select(SEL).eq("id", id).maybeSingle<Appt>();
  if (!appt || appt.salon_id !== salon.id) notFound();

  const { data: extrasRaw, error: extrasErr } = await supabase
    .from("appointments")
    .select("id, starts_at, ends_at, price_cents, extra_inside, service:services(name)")
    .eq("extra_of", appt.id)
    .order("created_at")
    .returns<Extra[]>();
  const sqlMissing = !!extrasErr;
  const extras = extrasRaw ?? [];

  // onde termina hoje (original + serviços que já estenderam o horário)
  const endsAt = [appt.ends_at, ...extras.filter((e) => !e.extra_inside).map((e) => e.ends_at)].sort().at(-1)!;
  const groupIds = [appt.id, ...extras.map((e) => e.id)];

  const [{ data: services }, { data: links }, { data: next }] = await Promise.all([
    supabase
      .from("services")
      .select("id, name, price_cents, duration_min, category")
      .eq("salon_id", salon.id)
      .eq("active", true)
      .order("sort_order")
      .order("name")
      .returns<{ id: string; name: string; price_cents: number; duration_min: number; category: string | null }[]>(),
    supabase
      .from("professional_services")
      .select("service_id, price_cents, duration_min")
      .eq("professional_id", appt.professional_id)
      .returns<{ service_id: string; price_cents: number | null; duration_min: number | null }[]>(),
    // próximo cliente do profissional, para avisar se estender encostar nele
    supabase
      .from("appointments")
      .select("starts_at, client:clients(name)")
      .eq("professional_id", appt.professional_id)
      .eq("status", "confirmed")
      .gte("starts_at", appt.starts_at)
      .not("id", "in", `(${groupIds.join(",")})`)
      .order("starts_at")
      .limit(1)
      .maybeSingle<{ starts_at: string; client: { name: string | null } | null }>(),
  ]);
  const options = orderLikeClient(services ?? [])
    .filter((s) => (links ?? []).some((l) => l.service_id === s.id))
    .map((s) => {
      const l = (links ?? []).find((x) => x.service_id === s.id);
      return { id: s.id, name: s.name, category: s.category, price_cents: l?.price_cents ?? s.price_cents, duration_min: l?.duration_min ?? s.duration_min };
    });

  const total = appt.price_cents + extras.reduce((n, e) => n + e.price_cents, 0);
  const dia = dayKey(appt.starts_at, tz).split("-").reverse().join("/");

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <Link href={returnTo} className="text-sm text-brand-700 dark:text-brand-300">
        ‹ Agenda
      </Link>
      <div>
        <h1 className="font-display text-3xl font-semibold">Acrescentar serviço</h1>
        <p className="mt-1 text-sm text-stone-500">
          {appt.client?.name ?? "Cliente"} · {appt.service?.name} com {appt.professional?.name} · {dia} às{" "}
          {formatTime(appt.starts_at, tz)}
        </p>
      </div>
      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {q.ok === "servico_tirado" && <Notice>Serviço acrescentado foi tirado.</Notice>}
      {sqlMissing && <Notice kind="error">Falta rodar o SQL no banco (acrescentar_servico.sql).</Notice>}

      <Card>
        <h2 className="font-semibold">Neste atendimento</h2>
        <ul className="mt-2 flex flex-col gap-2 text-sm">
          <li className="flex justify-between gap-3">
            <span>
              {appt.service?.name} · {formatTime(appt.starts_at, tz)}–{formatTime(appt.ends_at, tz)}
            </span>
            {showMoney && <span>{formatPrice(appt.price_cents)}</span>}
          </li>
          {extras.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                + {e.service?.name} ·{" "}
                {e.extra_inside
                  ? "no mesmo horário"
                  : `${formatTime(e.starts_at, tz)}–${formatTime(e.ends_at, tz)} (estendido)`}
              </span>
              <span className="flex items-center gap-2">
                {showMoney && formatPrice(e.price_cents)}
                {allowed && (
                  <form action={removeAddedService}>
                    <input type="hidden" name="id" value={e.id} />
                    <input type="hidden" name="return_to" value={here} />
                    <button className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs text-red-600 dark:border-stone-700 dark:bg-stone-900">
                      Tirar
                    </button>
                  </form>
                )}
              </span>
            </li>
          ))}
          {showMoney && extras.length > 0 && (
            <li className="flex justify-between border-t border-stone-200 pt-2 font-semibold dark:border-stone-800">
              <span>Total</span>
              <span>{formatPrice(total)}</span>
            </li>
          )}
        </ul>
      </Card>

      {appt.status === "cancelled" ? (
        <Card>
          <p className="text-sm text-stone-600 dark:text-stone-300">Este horário foi desmarcado.</p>
        </Card>
      ) : !allowed ? (
        <Card>
          <p className="text-sm text-stone-600 dark:text-stone-300">
            Acrescentar serviço não está liberado para você. Peça ao dono do salão para ligar “Acrescentar serviço no
            atendimento” no seu acesso, em Equipe.
          </p>
        </Card>
      ) : (
        <Card>
          <AddServiceForm
            id={appt.id}
            tz={tz}
            returnTo={returnTo}
            services={options}
            showMoney={showMoney}
            endsAtMin={toMin(endsAt)}
            nextStartMin={next ? toMin(next.starts_at) : null}
            nextLabel={next ? `${next.client?.name ?? "próximo cliente"} às ${formatTime(next.starts_at, tz)}` : null}
            endsLabel={formatTime(endsAt, tz)}
          />
        </Card>
      )}
    </main>
  );
}

/** Minutos desde 1970 (só para comparar horários no formulário). */
function toMin(iso: string) {
  return Math.round(Date.parse(iso) / 60_000);
}
