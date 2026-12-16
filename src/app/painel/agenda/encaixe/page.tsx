import Link from "next/link";
import { Card } from "@/components/ui";
import { can } from "@/lib/permissions";
import { requireSalon } from "@/lib/session";
import { isValidDay, todayIn } from "@/lib/time";
import { WalkInForm } from "./form";

export const metadata = { title: "Cliente encaixe | Agenda Inteligente" };

export default async function EncaixePage({
  searchParams,
}: {
  searchParams: Promise<{ data?: string; prof?: string }>;
}) {
  const q = await searchParams;
  const { supabase, membership } = await requireSalon();
  const salon = membership.salon;
  const today = todayIn(salon.timezone);
  // encaixe é lançado no dia do atendimento: hoje ou um dia que já passou
  const day = isValidDay(q.data) && q.data <= today ? q.data : today;

  let prosQuery = supabase.from("professionals").select("id, name").eq("salon_id", salon.id).eq("active", true).order("name");
  if (!can(membership, "agenda_equipe")) prosQuery = prosQuery.eq("id", membership.professional_id ?? "00000000-0000-0000-0000-000000000000");

  const [{ data: pros }, { data: services }, { data: clients }] = await Promise.all([
    prosQuery.returns<{ id: string; name: string }[]>(),
    supabase
      .from("services")
      .select("id, name, price_cents, category")
      .eq("salon_id", salon.id)
      .eq("active", true)
      .order("sort_order")
      .order("name")
      .returns<{ id: string; name: string; price_cents: number; category: string | null }[]>(),
    supabase
      .from("clients")
      .select("id, name, phone")
      .eq("salon_id", salon.id)
      .order("name")
      .limit(5000)
      .returns<{ id: string; name: string | null; phone: string }[]>(),
  ]);
  const ids = (pros ?? []).map((p) => p.id);
  const { data: links } = ids.length
    ? await supabase
        .from("professional_services")
        .select("professional_id, service_id, price_cents")
        .in("professional_id", ids)
        .returns<{ professional_id: string; service_id: string; price_cents: number | null }[]>()
    : { data: [] };

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <Link href={`/painel/agenda?data=${day}`} className="text-sm text-brand-700 dark:text-brand-300">
        ‹ Agenda
      </Link>
      <h1 className="font-display text-3xl font-semibold">Cliente encaixe</h1>
      <p className="text-sm text-stone-500">
        Para o atendimento que o profissional combinou direto com o cliente, sem horário marcado. Já entra como
        atendido: conta no dia, no faturamento e na comissão, e não ocupa nenhuma vaga da agenda nem do link.
      </p>
      <Card>
        <WalkInForm
          day={day}
          today={today}
          professionals={pros ?? []}
          services={services ?? []}
          links={links ?? []}
          initialProfessional={q.prof ?? membership.professional_id ?? ""}
          clients={clients ?? []}
          showMoney={can(membership, "faturamento")}
        />
      </Card>
    </main>
  );
}
