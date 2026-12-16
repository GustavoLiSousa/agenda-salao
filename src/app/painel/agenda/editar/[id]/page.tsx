import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui";
import { can } from "@/lib/permissions";
import { requireSalon } from "@/lib/session";
import { dayKey, formatTime } from "@/lib/time";
import { EditAppointmentForm } from "./form";

export const metadata = { title: "Editar agendamento | Agenda Inteligente" };

export default async function EditarAgendamentoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ volta?: string }>;
}) {
  const { id } = await params;
  const { volta } = await searchParams;
  const { supabase, membership } = await requireSalon();
  const salon = membership.salon;
  const tz = salon.timezone;
  const returnTo = volta?.startsWith("/painel/agenda") ? volta : "/painel/agenda";

  const { data: appt } = await supabase
    .from("appointments")
    .select("id, salon_id, professional_id, service_id, starts_at, status, notes, client:clients(name, phone)")
    .eq("id", id)
    .maybeSingle<{
      id: string;
      salon_id: string;
      professional_id: string;
      service_id: string;
      starts_at: string;
      status: string;
      notes: string | null;
      client: { name: string | null; phone: string } | null;
    }>();
  if (!appt || appt.salon_id !== salon.id) notFound();

  let prosQuery = supabase.from("professionals").select("id, name").eq("salon_id", salon.id).eq("active", true).order("name");
  if (!can(membership, "agenda_equipe"))
    prosQuery = prosQuery.eq("id", membership.professional_id ?? "00000000-0000-0000-0000-000000000000");
  const [{ data: pros }, { data: services }] = await Promise.all([
    prosQuery,
    supabase.from("services").select("id, name, category").eq("salon_id", salon.id).order("sort_order").order("name"),
  ]);
  const ids = (pros ?? []).map((p) => p.id);
  const { data: links } = ids.length
    ? await supabase.from("professional_services").select("professional_id, service_id").in("professional_id", ids)
    : { data: [] };

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <Link href={returnTo} className="text-sm text-brand-700 dark:text-brand-300">
        ‹ Agenda
      </Link>
      <div>
        <h1 className="font-display text-3xl font-semibold">Editar agendamento</h1>
        <p className="mt-1 text-sm text-stone-500">
          {appt.client?.name ?? "Cliente"} · marcado para {formatTime(appt.starts_at, tz)} de{" "}
          {dayKey(appt.starts_at, tz).split("-").reverse().join("/")}
        </p>
      </div>
      {appt.status === "cancelled" ? (
        <Card>
          <p className="text-sm text-stone-600 dark:text-stone-300">
            Este horário foi desmarcado. Para remarcar, faça um novo agendamento.
          </p>
        </Card>
      ) : (
        <Card>
          <EditAppointmentForm
            id={appt.id}
            tz={tz}
            returnTo={returnTo}
            professionals={pros ?? []}
            services={services ?? []}
            links={links ?? []}
            initial={{
              professional: appt.professional_id,
              service: appt.service_id,
              day: dayKey(appt.starts_at, tz),
              time: formatTime(appt.starts_at, tz),
              notes: appt.notes ?? "",
            }}
          />
        </Card>
      )}
    </main>
  );
}
