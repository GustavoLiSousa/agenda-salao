import { Button, Card, Field } from "@/components/ui";
import { META_PRICE_BRL } from "@/lib/whatsapp";

export type Usage = {
  monthly_limit: number;
  used: number;
  utility: number;
  marketing: number;
  skipped: number;
  official: boolean;
};

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Contador dos disparos do mês (cobrados na conta Meta do salão) e o limite
 * mensal. O atendente de IA responde quem chamou e não entra nessa conta.
 */
export function WhatsAppUsage({ usage, action }: { usage: Usage | null; action: (fd: FormData) => Promise<void> }) {
  if (!usage) {
    return (
      <Card className="flex flex-col gap-2">
        <h2 className="font-display text-lg font-semibold">Mensagens do mês</h2>
        <p className="text-sm text-stone-500">
          O contador ainda não foi ativado no banco. Rode o arquivo fase8_limite_whatsapp.sql no Supabase.
        </p>
      </Card>
    );
  }
  const cost = usage.utility * META_PRICE_BRL.utility + usage.marketing * META_PRICE_BRL.marketing;
  const pct = usage.monthly_limit > 0 ? Math.min(100, Math.round((usage.used / usage.monthly_limit) * 100)) : 100;
  const full = usage.used >= usage.monthly_limit;
  return (
    <Card className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-lg font-semibold">Mensagens do mês</h2>
        <p className="text-sm text-stone-500">
          {usage.official
            ? "As respostas para quem chamou o salão não têm custo na Meta. Já os avisos que o salão dispara (lembretes, vaga, pesquisa, retorno) são cobrados na conta Meta do salão, por isso têm um limite por mês."
            : "Os avisos que o salão dispara (lembretes, vaga, pesquisa, retorno) têm um limite por mês. Com o WhatsApp por QR code não há custo por mensagem, mas o limite protege o número: mandar muita mensagem de uma vez pode fazer o WhatsApp bloquear o número."}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between text-sm">
          <span>
            <b className="text-lg">{usage.used}</b> de {usage.monthly_limit} disparos usados
          </span>
          <span className="text-stone-500">{pct}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800">
          <div
            className={`h-full rounded-full ${full ? "bg-red-500" : pct >= 80 ? "bg-amber-500" : "bg-emerald-500"}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-stone-500">Utilidade (lembretes, vaga, pesquisa)</dt>
          <dd className="font-semibold">{usage.utility}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Marketing (retorno, abandonado)</dt>
          <dd className="font-semibold">{usage.marketing}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Estimativa na conta Meta</dt>
          <dd className="font-semibold">{usage.official ? brl(cost) : "—"}</dd>
        </div>
      </dl>
      <p className="text-xs text-stone-500">
        {usage.official
          ? `Estimativa com a tabela da Meta para o Brasil: cerca de ${brl(META_PRICE_BRL.utility)} por mensagem de utilidade e ${brl(
              META_PRICE_BRL.marketing,
            )} por mensagem de marketing. O valor exato aparece na cobrança da Meta.`
          : "Sem custo por mensagem no WhatsApp por QR code. A estimativa em reais só vale para a API oficial (Meta)."}
      </p>

      {(full || usage.skipped > 0) && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          Limite atingido: {usage.skipped} aviso(s) deste mês não saíram pelo WhatsApp. Os clientes com o app receberam pela
          notificação no celular. Para voltar a mandar pelo WhatsApp, aumente o limite abaixo.
        </p>
      )}

      <form action={action} className="flex flex-wrap items-end gap-2">
        <div className="w-48">
          <Field
            label="Limite de disparos por mês"
            name="wa_monthly_limit"
            type="number"
            min={0}
            max={100000}
            defaultValue={usage.monthly_limit}
            hint="Padrão: 300"
          />
        </div>
        <Button>Salvar limite</Button>
      </form>
    </Card>
  );
}
