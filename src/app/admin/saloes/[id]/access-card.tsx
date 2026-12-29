import { Badge, Card } from "@/components/ui";
import { TONE, fmtDateTime } from "@/lib/admin";
import type { AccessLevel } from "@/lib/access";
import { setSalonAccess } from "../actions";

const LEVELS: { key: AccessLevel; label: string; action: string; desc: string }[] = [
  { key: "liberado", label: "Liberado", action: "Liberar acesso", desc: "O salão usa tudo o que o plano dele permite." },
  {
    key: "restrito",
    label: "Restrito",
    action: "Restringir",
    desc: "O link para de aceitar agendamentos novos, e dono e equipe só consultam a agenda.",
  },
  {
    key: "bloqueado",
    label: "Bloqueado",
    action: "Bloquear tudo",
    desc: "Além do restrito, dono e equipe só veem a tela de acesso suspenso, com o botão do seu WhatsApp.",
  },
];

/** Controle de acesso do salão: três níveis, trocados só pelo administrador. */
export function AccessCard({ salonId, level, since }: { salonId: string; level: AccessLevel; since: string | null }) {
  return (
    <Card>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h2 className="font-display text-lg font-semibold">Acesso do salão</h2>
        <Badge className={level === "liberado" ? TONE.green : TONE.red}>{LEVELS.find((l) => l.key === level)?.label}</Badge>
        {level !== "liberado" && since && <span className="text-xs text-stone-500">desde {fmtDateTime(since)}</span>}
      </div>
      <p className="mb-3 text-xs text-stone-500">
        Só muda quando você toca aqui: vencimento, pagamento e situação da licença não mexem no acesso. Nada é apagado, e
        os horários já marcados continuam valendo.
      </p>
      <ul className="flex flex-col divide-y divide-stone-100 dark:divide-stone-800">
        {LEVELS.filter((l) => l.key !== level).map((l) => (
          <li key={l.key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-stone-600 dark:text-stone-300">
              <b className="text-stone-900 dark:text-stone-50">{l.label}:</b> {l.desc}
            </p>
            <form action={setSalonAccess} className="shrink-0">
              <input type="hidden" name="salon_id" value={salonId} />
              <input type="hidden" name="level" value={l.key} />
              <button
                className={`w-full rounded-xl px-4 py-2 text-sm font-semibold sm:w-auto ${
                  l.key === "liberado"
                    ? "bg-emerald-700 text-white hover:bg-emerald-800"
                    : "border border-red-300 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                }`}
              >
                {l.action}
              </button>
            </form>
          </li>
        ))}
      </ul>
    </Card>
  );
}
