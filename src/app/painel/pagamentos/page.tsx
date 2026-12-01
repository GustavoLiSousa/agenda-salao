import Link from "next/link";
import { Badge, Button, Card, GhostButton, Notice, PageHeader, Stat } from "@/components/ui";
import { formatPrice, whatsappLink } from "@/lib/format";
import { isPaymentsReady } from "@/lib/payments/server";
import { requireOwner } from "@/lib/session";
import { formatLongDate, formatTime } from "@/lib/time";
import { cancelMemberAction, connectMpAction, disableAccountAction, markRecoveryAction } from "./actions";

export const metadata = { title: "Pagamentos | Agenda Salão" };

type Account = {
  status: "active" | "disabled" | "error";
  status_detail: string | null;
  holder_name: string | null;
  live_mode: boolean;
  updated_at: string;
};
type Payment = {
  id: string;
  kind: string;
  amount_cents: number;
  net_cents: number | null;
  platform_fee_cents: number | null;
  status: string;
  method: string | null;
  created_at: string;
  refunded_at: string | null;
};
type Cart = {
  id: string;
  kind: string;
  status: string;
  description: string;
  amount_cents: number;
  created_at: string;
  recovery_sent_at: string | null;
  client: { name: string | null; phone: string } | null;
};
type Member = {
  id: string;
  name: string;
  status: string;
  price_cents: number;
  next_due: string | null;
  client: { name: string | null; phone: string } | null;
};

const ACCOUNT: Record<Account["status"], { label: string; tone: string }> = {
  active: { label: "Recebendo", tone: "bg-emerald-100 text-emerald-800" },
  error: { label: "Reconectar", tone: "bg-red-100 text-red-800" },
  disabled: { label: "Pausada", tone: "bg-stone-100 text-stone-700" },
};
const PAID = ["approved"];
const KIND: Record<string, string> = { deposit: "Sinal", package: "Pacote", club: "Clube", full: "Serviço" };
const OK: Record<string, string> = {
  conta: "Mercado Pago conectado! O salão já recebe pelo app.",
  pausado: "Pagamentos pelo app pausados.",
  clube: "Assinatura cancelada.",
};

export default async function PagamentosPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erro?: string }>;
}) {
  const q = await searchParams;
  const { supabase, membership } = await requireOwner();
  const salon = membership.salon;
  const tz = salon.timezone;
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const staleBefore = new Date(Date.now() - 30 * 60_000).toISOString();

  const [{ data: account }, { data: license }, { data: payments }, { data: carts }, { data: members }] = await Promise.all([
    supabase.from("salon_payment_accounts").select("*").eq("salon_id", salon.id).maybeSingle<Account>(),
    supabase.from("salon_licenses").select("take_rate_pct").eq("salon_id", salon.id).maybeSingle<{ take_rate_pct: number }>(),
    supabase
      .from("payments")
      .select("id, kind, amount_cents, net_cents, platform_fee_cents, status, method, created_at, refunded_at")
      .eq("salon_id", salon.id)
      .not("gateway_payment_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(100)
      .returns<Payment[]>(),
    supabase
      .from("checkouts")
      .select("id, kind, status, description, amount_cents, created_at, recovery_sent_at, client:clients(name, phone)")
      .eq("salon_id", salon.id)
      .in("status", ["open", "awaiting_payment", "expired"])
      .lt("created_at", staleBefore)
      .gt("created_at", new Date(Date.now() - 14 * 86_400_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(30)
      .returns<Cart[]>(),
    supabase
      .from("club_memberships")
      .select("id, name, status, price_cents, next_due, client:clients(name, phone)")
      .eq("salon_id", salon.id)
      .in("status", ["active", "overdue"])
      .order("status", { ascending: false })
      .returns<Member[]>(),
  ]);
  const rate = Number(license?.take_rate_pct ?? 1.5);
  const month = (payments ?? []).filter((p) => PAID.includes(p.status) && new Date(p.created_at) >= monthStart);
  const gross = month.reduce((s, p) => s + p.amount_cents, 0);
  const fee = month.reduce((s, p) => s + (p.platform_fee_cents ?? 0), 0);
  const net = month.reduce((s, p) => s + (p.net_cents ?? p.amount_cents), 0);
  const ready = isPaymentsReady();
  const acc = account && account.status !== "disabled" ? account : null;

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <PageHeader
        back={{ href: "/painel/configuracoes", label: "Ajustes" }}
        title="Pagamentos"
        subtitle="Sinal por PIX, pacotes pelo app e clube de assinatura, com o dinheiro caindo na conta do salão."
      />
      {q.ok && OK[q.ok] && <Notice kind="success">{OK[q.ok]}</Notice>}
      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {!ready && (
        <Notice>
          Os pagamentos pelo app ainda estão sendo ligados pelo administrador do sistema. Você já pode configurar sinal nos
          serviços e pacotes; eles passam a valer quando a conta estiver ativa.
        </Notice>
      )}

      {/* Conta de recebimento */}
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">Conta de recebimento</h2>
            <p className="text-sm text-stone-500">
              Mercado Pago: PIX cai na hora, cartão conforme o prazo da sua conta MP. Taxa do Agenda Salão:{" "}
              {String(rate).replace(".", ",")}% por pagamento (no PIX e no cartão avulso já sai descontada; no clube vem
              junto com a licença).
            </p>
          </div>
          {acc && <Badge className={ACCOUNT[acc.status].tone}>{ACCOUNT[acc.status].label}</Badge>}
        </div>

        {acc ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">
              Mercado Pago conectado{acc.holder_name ? `: ${acc.holder_name}` : ""}
              {!acc.live_mode && <span className="text-amber-700 dark:text-amber-300"> (modo de teste)</span>}
            </p>
            {acc.status_detail && <p className="text-sm text-amber-700 dark:text-amber-300">{acc.status_detail}</p>}
            <div className="flex flex-wrap gap-2">
              {acc.status !== "active" && (
                <form action={connectMpAction}>
                  <Button>Conectar de novo</Button>
                </form>
              )}
              <details>
                <summary className="cursor-pointer list-none rounded-xl border border-stone-300 px-3.5 py-2 text-sm dark:border-stone-700">
                  Pausar pagamentos
                </summary>
                <form action={disableAccountAction} className="mt-2 flex items-center gap-2 text-xs text-stone-500">
                  Os serviços deixam de pedir sinal e as vendas online somem até você conectar de novo.
                  <GhostButton className="border-red-300 text-red-600">Confirmar</GhostButton>
                </form>
              </details>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-stone-600 dark:text-stone-300">
              <li>Tenha uma conta Mercado Pago no nome do salão (pode ser a mesma da maquininha) com uma chave PIX cadastrada.</li>
              <li>Clique em Conectar, entre no Mercado Pago e autorize o Agenda Salão.</li>
              <li>Pronto: o dinheiro cai direto na sua conta Mercado Pago.</li>
            </ol>
            <form action={connectMpAction}>
              <Button disabled={!ready}>Conectar Mercado Pago</Button>
            </form>
          </div>
        )}
      </Card>

      {/* Como usar */}
      <div className="grid gap-2 sm:grid-cols-3">
        <Link href="/painel/servicos" className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm font-medium dark:border-stone-800 dark:bg-stone-900">
          💸 Sinal por serviço
          <span className="block text-xs font-normal text-stone-500">Em Serviços › Editar › Sinal para reservar</span>
        </Link>
        <Link href="/painel/pacotes" className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm font-medium dark:border-stone-800 dark:bg-stone-900">
          📦 Pacotes pelo app
          <span className="block text-xs font-normal text-stone-500">Em Pacotes › Como o cliente compra</span>
        </Link>
        <Link href="/painel/pacotes" className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm font-medium dark:border-stone-800 dark:bg-stone-900">
          🔁 Clube de assinatura
          <span className="block text-xs font-normal text-stone-500">Pacote com cobrança mensal no cartão</span>
        </Link>
      </div>

      {/* Resumo do mês */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Recebido no mês" value={formatPrice(gross)} hint={`${month.length} pagamento(s)`} />
        <Stat label="Taxa da plataforma" value={formatPrice(fee)} hint={`${String(rate).replace(".", ",")}% de cada pagamento`} />
        <Stat label="Líquido no Mercado Pago" value={formatPrice(Math.max(net, 0))} hint="Já sem as taxas do MP e da plataforma" />
        <Stat label="Assinantes do clube" value={String((members ?? []).filter((m) => m.status === "active").length)} />
      </div>

      {/* Carrinhos parados */}
      <Card className="flex flex-col gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">Pagamentos não concluídos</h2>
          <p className="text-sm text-stone-500">
            Clientes que começaram a pagar e pararam há mais de 30 minutos. Chame no WhatsApp para ajudar a concluir ou
            oferecer outro horário.
          </p>
        </div>
        {(carts ?? []).length === 0 ? (
          <p className="text-sm text-stone-500">Nenhum por enquanto.</p>
        ) : (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {(carts ?? []).map((c) => {
              const first = (c.client?.name ?? "").split(" ")[0];
              const msg =
                c.kind === "deposit"
                  ? `Oi${first ? `, ${first}` : ""}! Vi que você começou a agendar ${c.description.replace(/^Sinal: /, "")} aqui no ${salon.name} e não concluiu. Posso te ajudar ou sugerir outro horário?`
                  : `Oi${first ? `, ${first}` : ""}! Vi que você se interessou por ${c.description.replace(/^(Pacote|Clube): /, "")} aqui no ${salon.name}. Posso te ajudar a concluir?`;
              return (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {c.client?.name ?? "Cliente"} · {c.description}
                    </p>
                    <p className="text-xs text-stone-500">
                      {formatPrice(c.amount_cents)} · {formatLongDate(c.created_at, tz)} às {formatTime(c.created_at, tz)}
                      {c.recovery_sent_at ? " · já chamado" : ""}
                    </p>
                  </div>
                  {c.client && (
                    <form action={markRecoveryAction} className="flex items-center gap-2">
                      <input type="hidden" name="id" value={c.id} />
                      <a
                        href={whatsappLink(c.client.phone, msg)}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-xl bg-[#1f9d55] px-3 py-1.5 text-sm font-semibold text-white"
                      >
                        WhatsApp
                      </a>
                      {!c.recovery_sent_at && <GhostButton>Marcar como chamado</GhostButton>}
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {/* Clube */}
      {(members ?? []).length > 0 && (
        <Card className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-semibold">Assinantes do clube</h2>
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {(members ?? []).map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {m.client?.name ?? "Cliente"} · {m.name}
                  </p>
                  <p className="text-xs text-stone-500">
                    {formatPrice(m.price_cents)}/mês
                    {m.next_due ? ` · próxima em ${new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(`${m.next_due}T12:00:00Z`))}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge className={m.status === "active" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}>
                    {m.status === "active" ? "Em dia" : "Atrasado (agenda bloqueada)"}
                  </Badge>
                  <details>
                    <summary className="cursor-pointer list-none text-xs text-stone-500 underline">Cancelar</summary>
                    <form action={cancelMemberAction} className="mt-1">
                      <input type="hidden" name="id" value={m.id} />
                      <GhostButton className="border-red-300 text-red-600">Confirmar cancelamento</GhostButton>
                    </form>
                  </details>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Últimos pagamentos */}
      <Card className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-semibold">Últimos pagamentos</h2>
        {(payments ?? []).length === 0 ? (
          <p className="text-sm text-stone-500">Nenhum pagamento pelo app ainda.</p>
        ) : (
          <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {(payments ?? []).slice(0, 30).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  {KIND[p.kind] ?? p.kind} · {p.method === "PIX" ? "PIX" : p.method === "CREDIT_CARD" ? "Cartão" : p.method ?? ""}
                  <span className="block text-xs text-stone-500">
                    {formatLongDate(p.created_at, tz)} ·{" "}
                    {p.refunded_at ? "devolvido" : PAID.includes(p.status) ? "recebido" : p.status === "OVERDUE" ? "atrasado" : "aguardando"}
                  </span>
                </span>
                <span className="shrink-0 font-semibold">{formatPrice(p.amount_cents)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </main>
  );
}
