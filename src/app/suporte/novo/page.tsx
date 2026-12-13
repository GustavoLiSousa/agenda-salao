import { Card, PageHeader } from "@/components/ui";
import { NewTicketForm } from "@/components/support-forms";
import { openTicket } from "../actions";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSupportUser, supportAccess } from "../session";

export default async function NovoChamado({ searchParams }: { searchParams: Promise<{ tipo?: string; pagina?: string }> }) {
  const { tipo, pagina } = await searchParams;
  const kind = tipo === "ideia" ? "ideia" : "problema";
  const { membership } = await requireSupportUser(`/suporte/novo?tipo=${kind}`);
  const { tickets } = await supportAccess(membership?.salon.id);
  // equipe de salão sem chamado no plano: nem mostra a tela (só o dono vê o cadeado)
  if (kind === "problema" && !tickets && membership?.role !== "owner") redirect("/suporte");
  // só caminhos do próprio site (vem do botão "Relatar o problema" da tela de erro)
  const page = pagina && pagina.startsWith("/") && !pagina.startsWith("//") ? pagina.slice(0, 300) : null;
  return (
    <main className="flex flex-col gap-4">
      <PageHeader
        back={{ href: "/suporte", label: "Suporte e ideias" }}
        title={kind === "problema" ? "Relatar um problema" : "Enviar uma ideia"}
        subtitle={
          kind === "problema"
            ? "Quanto mais detalhe, mais rápido o suporte resolve."
            : "Ideias para o sistema, inclusive necessidades específicas do seu salão."
        }
      />
      <Card>
        {kind === "problema" && !tickets ? (
          <p className="text-sm">
            🔒 Suporte por chamado não está no plano do seu salão.{" "}
            <Link href="/planos" className="font-semibold underline">
              Ver os planos
            </Link>
          </p>
        ) : (
          <NewTicketForm action={openTicket} kind={kind} page={page} />
        )}
      </Card>
    </main>
  );
}
