import Link from "next/link";
import { whatsappLink } from "@/lib/format";

/** Link do salão sem agendamento novo. Não explica o motivo, para não expor o salão. */
export function BookingUnavailable({ salon }: { salon: { slug: string; name: string; whatsapp?: string | null } }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-5 py-10 text-center">
      <p className="text-sm font-medium text-stone-500">{salon.name}</p>
      <h1 className="font-display text-3xl font-semibold">Agendamento online indisponível no momento</h1>
      <p className="text-stone-600 dark:text-stone-300">Se você já tem horário marcado, ele continua valendo.</p>
      <div className="mt-2 flex flex-col gap-2">
        <Link
          href={`/minha-conta?salao=${salon.slug}`}
          className="rounded-2xl bg-stone-900 px-4 py-3.5 font-semibold text-white dark:bg-stone-100 dark:text-stone-900"
        >
          Ver meus horários
        </Link>
        {salon.whatsapp && (
          <a
            href={whatsappLink(salon.whatsapp, `Olá, ${salon.name}!`)}
            target="_blank"
            rel="noreferrer"
            className="rounded-2xl border border-stone-300 px-4 py-3.5 font-semibold dark:border-stone-700"
          >
            Falar com o salão
          </a>
        )}
      </div>
    </main>
  );
}
