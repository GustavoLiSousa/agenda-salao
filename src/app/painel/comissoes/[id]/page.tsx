import { lockedFeature } from "@/components/plan-lock";
import { redirect } from "next/navigation";
import { PeriodPicker, periodQuery, rangeLabel } from "@/components/period-picker";
import { Notice, PageHeader } from "@/components/ui";
import { loadCommissions, loadExceptions } from "@/lib/commissions";
import { can } from "@/lib/permissions";
import { resolvePeriod, type ReportQuery } from "@/lib/reports";
import { requireSalon } from "@/lib/session";
import { PrintButton } from "../../relatorios/print-button";
import { ProHeader, Statement } from "../statement";

export const metadata = { title: "Extrato de comissão | Agenda Inteligente" };

const OK: Record<string, string> = {
  pago: "Pagamento registrado.",
  desfeito: "Pagamento desfeito.",
  vale: "Lançamento registrado.",
  vale_desfeito: "Lançamento desfeito.",
  cortesia: "Atendimento marcado como cortesia.",
  sem_cortesia: "Cortesia retirada: a comissão volta para a regra atual.",
};

export default async function ExtratoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<ReportQuery & { ok?: string; erro?: string }>;
}) {
  const { id } = await params;
  const q = await searchParams;
  const { supabase, membership } = await requireSalon();
  const self = membership.professional_id === id;
  if (!self && !can(membership, "faturamento")) redirect("/painel");
  if (self && !can(membership, "faturamento")) redirect(`/painel/relatorios/ganhos?${new URLSearchParams(q as Record<string, string>)}`);
  const locked = await lockedFeature(membership.salon.id, "comissoes", "Comissões");
  if (locked) return locked;

  const salon = membership.salon;
  const period = resolvePeriod(q, salon.timezone);
  const [[s], exceptions] = await Promise.all([
    loadCommissions(supabase, salon, period.from, period.to, id),
    loadExceptions(supabase, id),
  ]);
  if (!s) redirect("/painel/comissoes");
  const qs = periodQuery(period);

  return (
    <main className="flex flex-col gap-5">
      <PageHeader
        back={{ href: `/painel/comissoes?${qs}`, label: "Comissões" }}
        title={<ProHeader name={s.name} photo={s.photo_url} />}
        subtitle={`Extrato de ${rangeLabel(period.from, period.to)} · ${salon.name}`}
        actions={
          <span className="print:hidden">
            <PrintButton />
          </span>
        }
      />
      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {q.ok && OK[q.ok] && <Notice kind="success">{OK[q.ok]}</Notice>}
      <PeriodPicker path={`/painel/comissoes/${id}`} period={period} />
      <Statement
        s={s}
        tz={salon.timezone}
        from={period.from}
        to={period.to}
        ret={qs}
        owner={membership.role === "owner"}
        exceptions={exceptions}
      />
    </main>
  );
}
