import { notFound } from "next/navigation";
import { Badge, Button, Card, Field, Notice, PageHeader, Select } from "@/components/ui";
import { TONE, fmtDate, fmtDateTime, type AdminSalon, listRpc } from "@/lib/admin";
import type { AccessLevel } from "@/lib/access";
import { formatPhone, formatPrice, whatsappLink } from "@/lib/format";
import { CYCLES, LICENSE_STATUS, paymentSituation, todayBR } from "@/lib/license";
import { PERMISSIONS } from "@/lib/permissions";
import { requireAdmin } from "@/lib/session";
import { featureLabel, type Plan } from "@/lib/plans";
import { PlanPicker } from "./plan-picker";
import { AccessCard } from "./access-card";
import { deletePayment, registerPayment, saveLicense, savePlanAssignment, setDomainStatus } from "../actions";

export const metadata = { title: "Salão | Administração" };

type Payment = { id: string; amount_cents: number; paid_on: string; method: string | null; notes: string | null };

const OK: Record<string, string> = {
  licenca: "Licença salva.",
  pagamento: "Pagamento registrado. O vencimento foi para o próximo ciclo.",
  apagado: "Pagamento apagado. Se precisar, ajuste o vencimento na licença.",
  "acesso-liberado": "Acesso liberado. O salão voltou a usar tudo, como estava.",
  "acesso-restrito": "Salão restrito. O link não aceita agendamentos novos e a agenda ficou só para consulta.",
  "acesso-bloqueado": "Salão bloqueado. Dono e equipe só veem a tela de acesso suspenso.",
  plano: "Plano e implantação salvos.",
  dominio: "Endereço próprio ativado.",
  "dominio-pendente": "Endereço próprio voltou para pendente.",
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
  const [{ data: salons }, { data: payments }, { data: plans }, { data: access }] = await Promise.all([
    listRpc<AdminSalon>(supabase, "admin_salons"),
    supabase
      .from("license_payments")
      .select("id, amount_cents, paid_on, method, notes")
      .eq("salon_id", id)
      .order("paid_on", { ascending: false })
      .limit(50)
      .returns<Payment[]>(),
    supabase.from("plans").select("*").order("sort_order").returns<Plan[]>(),
    supabase
      .from("salon_licenses")
      .select("access_level, access_changed_at")
      .eq("salon_id", id)
      .maybeSingle<{ access_level: AccessLevel; access_changed_at: string | null }>(),
  ]);
  const s = (salons ?? []).find((x) => x.id === id);
  if (!s) notFound();
  const sit = paymentSituation(s);
  const price = s.price_cents != null ? (s.price_cents / 100).toFixed(2).replace(".", ",") : "";
  const charge = `Olá! Passando para lembrar da licença da Agenda Inteligente do ${s.name}${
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

      <AccessCard salonId={s.id} level={access?.access_level ?? "liberado"} since={access?.access_changed_at ?? null} />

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

      <div className="grid gap-5 md:grid-cols-2">
        <Card>
          <h2 className="mb-1 font-display text-lg font-semibold">Plano e implantação</h2>
          <p className="mb-3 text-xs text-stone-500">
            Vale só o que o plano libera (mais os extras marcados), inclusive durante o teste. Sem plano escolhido, o salão usa tudo.
          </p>
          <form action={savePlanAssignment} className="grid gap-3">
            <input type="hidden" name="salon_id" value={s.id} />
            <PlanPicker
              plans={(plans ?? []).map((p) => ({
                key: p.key,
                name: p.name,
                price_month_cents: p.price_month_cents,
                active: p.active,
                features: p.features,
              }))}
              current={s.plan_key ?? null}
              extras={s.extra_features ?? []}
            />
            {(() => {
              // valor que o salão paga hoje x preço de tabela do plano escolhido
              const p = (plans ?? []).find((x) => x.key === s.plan_key) ?? null;
              const cycle = s.cycle ?? "mensal";
              const months = cycle === "anual" ? 12 : cycle === "semestral" ? 6 : cycle === "trimestral" ? 3 : 1;
              const table = p ? (cycle === "anual" && p.price_year_cents ? p.price_year_cents : p.price_month_cents * months) : null;
              return (
                <label className="flex items-start gap-2 rounded-xl border border-stone-200 p-3 text-sm dark:border-stone-800">
                  <input type="checkbox" name="use_plan_price" defaultChecked={s.price_cents == null} className="mt-0.5" />
                  <span>
                    <b>Cobrar o preço de tabela do plano</b>
                    {table != null && (
                      <>
                        {" "}
                        ({formatPrice(table)} por ciclo {cycle})
                      </>
                    )}
                    <span className="block text-xs text-stone-500">
                      Hoje este salão paga {s.price_cents != null ? formatPrice(s.price_cents) : "um valor ainda não definido"}.
                      Marque para trocar pelo preço da tabela. Deixe desmarcado para manter um valor combinado (com desconto,
                      por exemplo).
                    </span>
                  </span>
                </label>
              );
            })()}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Implantação (R$)"
                name="setup_fee"
                inputMode="decimal"
                defaultValue={s.setup_fee_cents != null ? (s.setup_fee_cents / 100).toFixed(2).replace(".", ",") : ""}
                placeholder={(() => {
                  const p = (plans ?? []).find((x) => x.key === s.plan_key);
                  return p ? (p.setup_fee_cents / 100).toFixed(2).replace(".", ",") : "497,00";
                })()}
              />
              <Field label="Implantação paga em" name="setup_paid_on" type="date" defaultValue={s.setup_paid_on ?? ""} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="setup_waived" defaultChecked={!!s.setup_waived} /> Isentar a implantação (negociado)
            </label>
            <Button className="justify-self-start">Salvar plano</Button>
          </form>
          {s.extra_features && s.extra_features.length > 0 && (
            <p className="mt-2 text-xs text-stone-500">Extras: {s.extra_features.map(featureLabel).join(", ")}</p>
          )}
        </Card>

        <Card>
          <h2 className="mb-1 font-display text-lg font-semibold">Endereço próprio</h2>
          {s.custom_domain ? (
            <>
              <p className="break-all text-sm">
                <a href={`https://${s.custom_domain}`} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                  {s.custom_domain}
                </a>{" "}
                <Badge className={s.custom_domain_status === "ativo" ? TONE.green : TONE.amber}>
                  {s.custom_domain_status === "ativo" ? "Ativo" : "Pendente"}
                </Badge>
              </p>
              <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs text-stone-500">
                <li>Na Vercel, abra o projeto, vá em Settings › Domains e adicione {s.custom_domain}.</li>
                <li>O dono cria no provedor do domínio um CNAME apontando para cname.vercel-dns.com (a Vercel mostra o valor exato).</li>
                <li>No Supabase, em Authentication › URL Configuration, adicione {`https://${s.custom_domain}/**`} em Redirect URLs.</li>
                <li>Quando a Vercel mostrar &quot;Valid Configuration&quot;, clique em Ativar.</li>
              </ol>
              <form action={setDomainStatus} className="mt-3">
                <input type="hidden" name="salon_id" value={s.id} />
                <input type="hidden" name="status" value={s.custom_domain_status === "ativo" ? "pendente" : "ativo"} />
                <Button>{s.custom_domain_status === "ativo" ? "Voltar para pendente" : "Ativar endereço"}</Button>
              </form>
            </>
          ) : (
            <p className="text-sm text-stone-500">
              O dono ainda não pediu. Quem tem o recurso &quot;Endereço próprio&quot; preenche em Ajustes › Marca própria.
            </p>
          )}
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
