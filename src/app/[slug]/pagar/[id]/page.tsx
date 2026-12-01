import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyButton } from "@/components/copy-button";
import { Card, GhostButton, Notice } from "@/components/ui";
import { formatPrice, whatsappLink } from "@/lib/format";
import { serverDb, syncCheckout } from "@/lib/payments/server";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { formatTime } from "@/lib/time";
import { cancelCheckoutAction, checkPaidAction } from "./actions";
import { AutoRefresh } from "./auto-refresh";
import { PayForm } from "./pay-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pagamento", robots: { index: false } };

type View = {
  id: string;
  kind: "deposit" | "package" | "club";
  status: "open" | "awaiting_payment" | "paid" | "expired" | "cancelled" | "refunded";
  description: string;
  amount_cents: number;
  billing_type: string | null;
  invoice_url: string | null;
  pix_payload: string | null;
  pix_qr_image: string | null;
  pix_expires_at: string | null;
  salon_name: string;
  salon_slug: string;
  salon_whatsapp: string | null;
  manage_token: string | null;
  hold_expires_at: string | null;
  client_name: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TZ = "America/Sao_Paulo";

async function load(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("checkout_view", { p_id: id }).maybeSingle<View>();
  return data;
}

export default async function PagarPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; id: string }>;
  searchParams: Promise<{ erro?: string; conferido?: string }>;
}) {
  const [{ slug, id }, q] = await Promise.all([params, searchParams]);
  if (!isSupabaseConfigured() || !UUID.test(id)) notFound();
  let c = await load(id);
  const {
    data: { user },
  } = await (await createClient()).auth.getUser();
  if (!c || c.salon_slug !== slug) notFound();

  // esperando o pagamento: confere no banco (o aviso automático pode demorar uns segundos)
  if (c.status === "awaiting_payment") {
    try {
      const r = await syncCheckout(serverDb(), id);
      if (r === "paid") c = (await load(id)) ?? c;
    } catch {}
  }

  const back =
    c.kind === "deposit" && c.manage_token ? `/${slug}/agendamento/${c.manage_token}` : `/minha-conta/salao/${slug}`;
  const holdOver = c.kind === "deposit" && c.hold_expires_at && new Date(c.hold_expires_at).getTime() < Date.now();
  const waitingPix = c.status === "awaiting_payment" && c.billing_type === "PIX" && c.pix_payload;
  const title = c.kind === "deposit" ? "Pagar sinal" : c.kind === "club" ? "Assinar clube" : "Comprar pacote";

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-4 px-5 py-6">
      <Link href={back} className="text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100">
        ‹ Voltar
      </Link>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700 dark:text-brand-300">{c.salon_name}</p>
        <h1 className="font-display text-3xl font-semibold">{title}</h1>
      </div>
      {q.erro && <Notice kind="error">{q.erro}</Notice>}

      <Card className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{c.description}</p>
          {c.kind === "club" && <p className="text-sm text-stone-500">Cobrança mensal no cartão</p>}
          {c.kind === "deposit" && c.hold_expires_at && c.status !== "paid" && !holdOver && (
            <p className="text-sm text-stone-500">Horário reservado até {formatTime(c.hold_expires_at, TZ)}</p>
          )}
        </div>
        <p className="shrink-0 font-display text-2xl font-semibold">
          {formatPrice(c.amount_cents)}
          {c.kind === "club" && <span className="text-sm font-normal text-stone-500">/mês</span>}
        </p>
      </Card>

      {c.status === "paid" && (
        <>
          <Notice kind="success">
            {c.kind === "deposit"
              ? "Sinal recebido! Seu horário está garantido."
              : c.kind === "club"
                ? "Assinatura ativa! O saldo do mês já está em Meus pacotes."
                : "Pagamento recebido! O pacote já está em Meus pacotes."}
          </Notice>
          <Link
            href={back}
            className="rounded-2xl bg-stone-900 p-4 text-center font-semibold text-white dark:bg-stone-100 dark:text-stone-900"
          >
            {c.kind === "deposit" ? "Ver meu horário" : "Ver meus pacotes"}
          </Link>
        </>
      )}

      {(c.status === "expired" || c.status === "cancelled" || holdOver) && c.status !== "paid" && (
        <>
          <Notice kind="error">
            {c.kind === "deposit"
              ? "O tempo para pagar o sinal acabou e o horário foi liberado. Se você pagou agora há pouco, o valor volta automaticamente."
              : "Este pagamento foi cancelado."}
          </Notice>
          <Link
            href={c.kind === "deposit" ? `/${slug}/agendar` : `/minha-conta/salao/${slug}#pacotes`}
            className="rounded-2xl bg-stone-900 p-4 text-center font-semibold text-white dark:bg-stone-100 dark:text-stone-900"
          >
            {c.kind === "deposit" ? "Escolher outro horário" : "Ver pacotes"}
          </Link>
        </>
      )}

      {c.status === "refunded" && <Notice>Este pagamento foi devolvido.</Notice>}

      {waitingPix && !holdOver && (
        <Card className="flex flex-col items-center gap-3 text-center">
          <AutoRefresh />
          <p className="text-sm text-stone-500">Abra o app do seu banco, escolha PIX e leia o QR Code ou use o copia e cola.</p>
          {c.pix_qr_image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`data:image/png;base64,${c.pix_qr_image}`}
              alt="QR Code PIX"
              width={220}
              height={220}
              className="rounded-xl bg-white p-2"
            />
          )}
          <p className="w-full break-all rounded-xl bg-stone-50 p-3 text-left font-mono text-xs dark:bg-stone-800">{c.pix_payload}</p>
          <CopyButton text={c.pix_payload!} label="Copiar código PIX" />
          <p className="text-xs text-stone-500">Esta tela atualiza sozinha quando o pagamento cair.</p>
          <form action={checkPaidAction}>
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="id" value={id} />
            <GhostButton>Já paguei</GhostButton>
          </form>
          {q.conferido && <p className="text-xs text-amber-700 dark:text-amber-300">Ainda não apareceu. Pode levar alguns segundos.</p>}
        </Card>
      )}

      {c.status === "awaiting_payment" && c.billing_type === "CREDIT_CARD" && c.invoice_url && (
        <Card className="flex flex-col gap-3">
          <p className="text-sm text-stone-500">
            O pagamento com cartão é feito na página segura do Mercado Pago. Se você já pagou, aguarde alguns segundos.
          </p>
          <a
            href={c.invoice_url}
            className="rounded-2xl bg-stone-900 p-4 text-center font-semibold text-white dark:bg-stone-100 dark:text-stone-900"
          >
            Abrir página de pagamento
          </a>
          <form action={checkPaidAction}>
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="id" value={id} />
            <GhostButton className="w-full">Já paguei</GhostButton>
          </form>
        </Card>
      )}

      {(c.status === "open" || (c.status === "awaiting_payment" && !waitingPix && !c.invoice_url)) && !holdOver && (
        <Card>
          <PayForm slug={slug} id={id} kind={c.kind} email={user?.email ?? ""} />
        </Card>
      )}

      {c.status === "awaiting_payment" && waitingPix && !holdOver && (
        <details className="text-sm text-stone-500">
          <summary className="cursor-pointer">Prefere pagar de outro jeito?</summary>
          <div className="mt-3">
            <PayForm slug={slug} id={id} kind={c.kind} email={user?.email ?? ""} />
          </div>
        </details>
      )}

      {c.kind !== "deposit" && (c.status === "open" || c.status === "awaiting_payment") && (
        <form action={cancelCheckoutAction} className="text-center">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="id" value={id} />
          <button className="text-sm text-stone-500 underline-offset-4 hover:underline">Desistir desta compra</button>
        </form>
      )}

      {c.salon_whatsapp && (
        <a
          href={whatsappLink(c.salon_whatsapp, `Olá! Preciso de ajuda com o pagamento: ${c.description}.`)}
          target="_blank"
          rel="noreferrer"
          className="text-center text-sm text-stone-500 underline-offset-4 hover:underline"
        >
          Precisa de ajuda? Fale com o salão
        </a>
      )}
    </main>
  );
}
