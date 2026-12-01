import { notFound } from "next/navigation";
import { Badge, Button, Card, Field, Notice, PageHeader, Select } from "@/components/ui";
import { TONE, fmtDate, fmtDateTime, type AdminSalon, listRpc } from "@/lib/admin";
import { formatPhone, formatPrice, whatsappLink } from "@/lib/format";
import { CYCLES, LICENSE_STATUS, paymentSituation, todayBR } from "@/lib/license";
import { PERMISSIONS } from "@/lib/permissions";
import { requireAdmin } from "@/lib/session";
import { deletePayment, registerPayment, saveLicense, saveTakeRate } from "../actions";

export const metadata = { title: "Salão | Administração" };

type Payment = { id: string; amount_cents: number; paid_on: string; method: string | null; notes: string | null };

const OK: Record<string, string> = {
  licenca: "Licença salva.",
  pagamento: "Pagamento registrado. O vencimento foi para o próximo ciclo.",
  apagado: "Pagamento apagado. Se precisar, ajuste o vencimento na licença.",
  taxa: "Taxa da plataforma salva. Vale para os próximos pagamentos.",
};

const permLabel = (k: string) => PERMISSIONS.find((p) => p.key === k)?.label ?? k;

export default async function AdminSalao({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; erro?: string }>;
}) {
  const [{ id }, q] = await Promise.all([params, searchParams]);
  const { supabase } = await requireAdmin();
  type Volume = {
    salon_id: string;
    take_rate_pct: number;
    account_status: string | null;
    payments: number;
    volume_cents: number;
    platform_fee_cents: number;
    fee_to_bill_cents: number;
  };
  const [{ data: salons }, { data: payments }, { data: volumes }] = await Promise.all([
    listRpc<AdminSalon>(supabase, "admin_salons"),
    supabase
      .from("license_payments")
      .select("id, amount_cents, paid_on, method, notes")
      .eq("salon_id", id)
      .order("paid_on", { ascending: false })
      .limit(50)
      .returns<Payment[]>(),
    supabase.rpc("admin_payment_volume").returns<Volume>(),
  ]);
  const vol = ((volumes ?? []) as unknown as Volume[]).find((v) => v.salon_id === id);
  const s = (salons ?? []).find((x) => x.id === id);
  if (!s) notFound();
  const sit = paymentSituation(s);
  const price = s.price_cents != null ? (s.price_cents / 100).toFixed(2).replace(".", ",") : "";
  const charge = `Olá! Passando para lembrar da licença do Agenda Salão do ${s.name}${
    s.price_cents ? ` (${formatPrice(s.price_cents)})` : ""
  }, com vencimento em ${fmtDate(s.next_due)}. Qualquer dúvida, estou à disposição!`;

  return (
    <main className="flex flex-col gap-5">
      <PageHeader
        back={{ href: "/admin/saloes", label: "Salões" }}
        title={s.name}
        subtitle={`/${s.slug} · cadastrado em ${fmtDate(s.created_at)}`}
        actions={<Badge className={TONE[sit.tone]}>{sit.label}</Badge>}
      />
      {q.ok && OK[q.ok] && <Notice kind="success">{OK[q.ok]}</Notice>}
      {q.erro && <Notice kind="error">{q.erro}</Notice>}

      <Card>
        <h2 className="mb-1 font-display text-lg font-semibold">Pagamentos pelo app (Mercado Pago)</h2>
        <p className="mb-3 text-sm text-stone-500">
          Conta:{" "}
          {vol?.account_status === "active"
            ? "recebendo"
            : vol?.account_status === "error"
              ? "precisa reconectar"
              : vol?.account_status === "disabled"
                ? "pausada"
                : "não conectada"}
          {" · "}Este mês: {vol?.payments ?? 0} pagamento(s), {formatPrice(Number(vol?.volume_cents ?? 0))} transacionados,{" "}
          <b>{formatPrice(Number(vol?.platform_fee_cents ?? 0))} de taxa para a plataforma</b>.
          {Number(vol?.fee_to_bill_cents ?? 0) > 0 && (
            <>
              {" "}
              Desse total, <b>{formatPrice(Number(vol?.fee_to_bill_cents))}</b> vieram de mensalidades do clube e precisam ser
              cobrados junto com a licença (o Mercado Pago não separa a taxa nas assinaturas).
            </>
          )}
        </p>
        <form action={saveTakeRate} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="salon_id" value={s.id} />
          <div className="w-40">
            <Field
              label="Taxa da plataforma (%)"
              name="take_rate"
              inputMode="decimal"
              defaultValue={String(vol?.take_rate_pct ?? 1.5).replace(".", ",")}
            />
          </div>
          <Button>Salvar taxa</Button>
        </form>
        <p className="mt-2 text-xs text-stone-500">
          Sinal e pacotes: o Mercado Pago separa sua parte sozinho. Clube: fica registrada aqui para cobrar com a licença. 0 = isento.
        </p>
      </Card>

      <div className="grid gap-5 md:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-display text-lg font-semibold">Licença</h2>
          <form action={saveLicense} className="grid gap-3 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
            <input type="hidden" name="salon_id" value={s.id} />
            <Field label="Valor (R$)" name="price" inputMode="decimal" defaultValue={price} placeholder="89,90" />
            <Select label="Cobrança" name="cycle" defaultValue={s.cycle ?? "mensal"}>
              {Object.entries(CYCLES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
            <Field label="Próximo vencimento" name="next_due" type="date" defaultValue={s.next_due ?? ""} />
            <Select label="Situação" name="status" defaultValue={s.status ?? "teste"}>
              {Object.entries(LICENSE_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
            <div className="sm:col-span-2 md:col-span-1 xl:col-span-2">
              <Field label="Observações" name="notes" defaultValue={s.notes ?? ""} placeholder="Ex.: paga por Pix todo dia 10" />
            </div>
            <Button className="sm:col-span-2 md:col-span-1 xl:col-span-2 sm:justify-self-start">Salvar licença</Button>
          </form>
          {s.whatsapp && (
            <a
              href={whatsappLink(s.whatsapp, charge)}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-block rounded-xl border border-emerald-600/40 px-3 py-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400"
            >
              Lembrar o salão no WhatsApp
            </a>
          )}
        </Card>

        <Card>
          <h2 className="mb-3 font-display text-lg font-semibold">Registrar pagamento</h2>
          <form action={registerPayment} className="grid gap-3 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
            <input type="hidden" name="salon_id" value={s.id} />
            <Field label="Valor recebido (R$)" name="amount" inputMode="decimal" defaultValue={price} required />
            <Field label="Data" name="paid_on" type="date" defaultValue={todayBR()} required />
            <Field label="Forma (opcional)" name="method" placeholder="Pix, cartão..." />
            <Field label="Obs. (opcional)" name="notes" />
            <Button className="sm:col-span-2 md:col-span-1 xl:col-span-2 sm:justify-self-start">Registrar</Button>
          </form>
          <p className="mt-2 text-xs text-stone-500">Ao registrar, a licença fica ativa e o vencimento anda um ciclo.</p>
        </Card>
      </div>

      <Card className="p-0">
        <h2 className="border-b border-stone-100 px-4 py-3 font-display text-lg font-semibold dark:border-stone-800">
          Pagamentos recebidos
        </h2>
        {(payments ?? []).length === 0 ? (
          <p className="px-4 py-6 text-sm text-stone-500">Nenhum pagamento registrado ainda.</p>
        ) : (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {(payments ?? []).map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="w-24 text-stone-500">{fmtDate(p.paid_on)}</span>
                <span className="font-medium">{formatPrice(p.amount_cents)}</span>
                <span className="min-w-0 flex-1 truncate text-stone-500">{[p.method, p.notes].filter(Boolean).join(" · ")}</span>
                <form action={deletePayment}>
                  <input type="hidden" name="salon_id" value={s.id} />
                  <input type="hidden" name="payment_id" value={p.id} />
                  <button className="text-xs text-red-600 hover:underline">Apagar</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="mb-3 font-display text-lg font-semibold">Cadastros e vínculos</h2>
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs uppercase tracking-wider text-stone-500">Clientes</dt>
            <dd className="font-medium">{s.clients_count}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wider text-stone-500">Agendamentos (30 dias)</dt>
            <dd className="font-medium">{s.appts_30d}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wider text-stone-500">Último agendamento</dt>
            <dd className="font-medium">{fmtDateTime(s.last_appt)}</dd>
          </div>
        </dl>
        <h3 className="mt-4 text-sm font-semibold">Proprietário</h3>
        {s.owners.length === 0 ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">Nenhum dono com conta. Este salão está sem responsável.</p>
        ) : (
          <ul className="break-all text-sm">
            {s.owners.map((o) => (
              <li key={o.email}>
                {o.name} <span className="text-stone-500">· {o.email}</span>
              </li>
            ))}
          </ul>
        )}
        {s.whatsapp && <p className="mt-1 text-sm text-stone-500">WhatsApp do salão: {formatPhone(s.whatsapp)}</p>}
        <h3 className="mt-4 text-sm font-semibold">Equipe</h3>
        {s.team.length === 0 ? (
          <p className="text-sm text-stone-500">Nenhum profissional.</p>
        ) : (
          <ul className="divide-y divide-stone-100 break-words text-sm dark:divide-stone-800">
            {s.team.map((t, i) => (
              <li key={i} className="py-2">
                <span className="font-medium">{t.name}</span>
                {!t.active && <span className="text-stone-500"> (inativo)</span>}
                <span className="break-all text-stone-500"> · {t.email ?? "sem conta no app"}</span>
                {t.email && s.owners.some((o) => o.email === t.email) ? (
                  <p className="text-xs text-stone-500">É o dono: pode tudo.</p>
                ) : t.email && (
                  <p className="text-xs text-stone-500">
                    Pode: {t.permissions?.length ? t.permissions.map(permLabel).join("; ") : "só a própria agenda (padrão)"}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </main>
  );
}
