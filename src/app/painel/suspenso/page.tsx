import { redirect } from "next/navigation";
import { Card } from "@/components/ui";
import { getSalonAccess } from "@/lib/access";
import { whatsappLink } from "@/lib/format";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Acesso suspenso | Agenda Inteligente" };

/** Bloqueio total: a única tela que o dono e a equipe veem. */
export default async function SuspensoPage() {
  const { membership } = await requireUser();
  if (!membership) redirect("/painel");
  const { level, contact } = await getSalonAccess(membership.salon.id);
  if (level !== "bloqueado") redirect("/painel");
  return (
    <main className="mx-auto w-full max-w-lg py-6">
      <Card className="flex flex-col items-center gap-4 py-10 text-center">
        <h1 className="font-display text-2xl font-semibold">Acesso suspenso</h1>
        <p className="max-w-sm text-sm text-stone-600 dark:text-stone-300">
          O acesso do salão “{membership.salon.name}” à Agenda Inteligente está suspenso. Seus dados estão guardados e voltam
          como estavam quando o acesso for liberado.
        </p>
        {contact && (
          <a
            href={whatsappLink(contact, `Olá! Sou do salão "${membership.salon.name}". Quero liberar o acesso à Agenda Inteligente.`)}
            target="_blank"
            rel="noreferrer"
            className="rounded-xl bg-green-700 px-5 py-3 text-sm font-semibold text-white hover:bg-green-800"
          >
            Falar no WhatsApp
          </a>
        )}
      </Card>
    </main>
  );
}
