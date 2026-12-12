import { after } from "next/server";
import { Badge, Button, Card, Field, GhostButton, Notice, PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/lib/admin";
import { runAutomations } from "@/lib/automations";
import { hasFeature } from "@/lib/plans";
import { getSalonPlan, requireOwner } from "@/lib/session";
import { platformConnection } from "@/lib/whatsapp";
import { evolutionEnv } from "@/lib/evolution";
import { QrConnect } from "./qr-connect";
import { removeWhatsApp, runNow, saveAutomations, saveWhatsApp, saveWhatsAppLimit, sendWhatsAppTest } from "./actions";
import { WhatsAppUsage, type Usage } from "./whatsapp-usage";
import { WhatsAppAgent, type AgentStatus } from "./whatsapp-agent";
import { headers } from "next/headers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Automações | Agenda Inteligente" };

const KIND: Record<string, string> = {
  lembrete_24h: "Lembrete 24h",
  lembrete_2h: "Lembrete 2h",
  vaga: "Vaga aberta",
  retorno: "Retorno",
  avaliacao: "Pesquisa",
  carrinho: "Agendamento abandonado",
  teste: "Teste",
};
const STATUS: Record<string, [string, string]> = {
  pending: ["Na fila", "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300"],
  sending: ["Enviando", "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300"],
  sent: ["Enviada", "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"],
  failed: ["Falhou", "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300"],
  skipped: ["Não enviada", "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"],
};

type OutRow = { id: number; kind: string; phone: string; body: string; status: string; error: string | null; created_at: string; client: { name: string | null } | null };
type WaitRow = {
  id: string;
  day: string;
  status: string;
  notified_count: number;
  client: { name: string | null; phone: string } | null;
  service: { name: string } | null;
  professional: { name: string } | null;
};

function Toggle({
  name,
  label,
  desc,
  defaultChecked,
  locked,
}: {
  name: string;
  label: string;
  desc: string;
  defaultChecked?: boolean;
  /** Fora do plano: aparece desligado, com cadeado. */
  locked?: boolean;
}) {
  return (
    <label
      className={`flex items-start gap-3 rounded-xl border border-stone-200 p-3 dark:border-stone-800 ${locked ? "opacity-60" : ""}`}
    >
      <input
        type="checkbox"
        name={name}
        defaultChecked={locked ? false : defaultChecked}
        disabled={locked}
        className="mt-1 h-5 w-5 shrink-0 accent-emerald-600"
      />
      <span>
        <span className="block font-medium">
          {label}
          {locked && <span className="ml-2 text-xs font-semibold text-fuchsia-700 dark:text-fuchsia-300">🔒 não está no seu plano</span>}
        </span>
        <span className="block text-sm text-stone-500">{desc}</span>
      </span>
    </label>
  );
}

const phoneText = (p: string) => p.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");

export default async function AutomacoesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erro?: string; wa?: string; teste?: string; rodou?: string; ia?: string; limite?: string }>;
}) {
  const q = await searchParams;
  const { supabase, membership } = await requireOwner();
  const s = membership.salon;
  // abrir a tela também acorda o relógio (e grava o endereço do app para ele)
  after(runAutomations);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: s.timezone }).format(new Date());
  const plan = await getSalonPlan(s.id);
  const off = (key: string) => !hasFeature(plan, key);
  const [{ data: waStatus, error: waError }, { data: outbox }, { data: waitlist }, agent, usage] = await Promise.all([
    supabase.rpc("salon_whatsapp_status", { p_salon: s.id }).maybeSingle<{ provider: string; connected_at: string; label: string }>(),
    supabase
      .from("message_outbox")
      .select("id, kind, phone, body, status, error, created_at, client:clients(name)")
      .eq("salon_id", s.id)
      .order("created_at", { ascending: false })
      .limit(40)
      .returns<OutRow[]>(),
    supabase
      .from("waitlist_entries")
      .select("id, day, status, notified_count, client:clients(name, phone), service:services(name), professional:professionals(name)")
      .eq("salon_id", s.id)
      .eq("status", "waiting")
      .gte("day", today)
      .order("day")
      .limit(50)
      .returns<WaitRow[]>(),
    supabase.rpc("whatsapp_agent_status", { p_salon: s.id }).maybeSingle<AgentStatus>(),
    supabase.rpc("whatsapp_usage", { p_salon: s.id }).maybeSingle<Usage>(),
  ]);
  const h = await headers();
  const origin =
    (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "") ||
    `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host") ?? ""}`;
  const notReady = !!waError || s.auto_reminders === undefined;
  const platform = platformConnection();
  const qrReady = !!evolutionEnv();

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-5 pb-10">
      <PageHeader
        title="Automações"
        subtitle="Mensagens que saem sozinhas para o cliente, pelo WhatsApp e pelo app."
        actions={
          <form action={runNow}>
            <GhostButton>Rodar agora</GhostButton>
          </form>
        }
      />
      {q.ok && <Notice kind="success">Automações salvas.</Notice>}
      {q.wa === "1" && <Notice kind="success">WhatsApp conectado. Mande um teste para conferir.</Notice>}
      {q.wa === "0" && <Notice>WhatsApp desconectado.</Notice>}
      {q.teste && <Notice kind="success">Teste enviado para a fila. Veja o resultado no histórico abaixo em alguns segundos.</Notice>}
      {q.limite && <Notice kind="success">Limite de WhatsApp salvo.</Notice>}
      {q.rodou && <Notice kind="success">Automações conferidas agora.</Notice>}
      {q.ia === "1" && <Notice kind="success">Atendente no WhatsApp ligado.</Notice>}
      {q.ia === "0" && <Notice>Atendente no WhatsApp salvo (desligado).</Notice>}
      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {notReady && (
        <Notice kind="error">
          As automações ainda não foram ativadas no banco de dados. Rode o arquivo automacoes_clientes.sql no Supabase.
        </Notice>
      )}

      {/* WhatsApp */}
      <Card className="flex flex-col gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold">WhatsApp do salão</h2>
          <p className="text-sm text-stone-500">
            As mensagens saem do número que você conectar aqui. Clientes com o app instalado também recebem a notificação no
            celular.
          </p>
        </div>
        {waStatus && waStatus.provider !== "qrcode" ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
            <span>
              ✅ Conectado pela <b>{waStatus.provider === "zapi" ? "Z-API (não oficial)" : "API oficial do WhatsApp"}</b> · {waStatus.label} · desde{" "}
              {fmtDateTime(waStatus.connected_at)}
            </span>
            <form action={removeWhatsApp}>
              <button className="text-sm font-medium text-rose-700 underline-offset-2 hover:underline dark:text-rose-300">
                Desconectar
              </button>
            </form>
          </div>
        ) : waStatus ? null : platform ? (
          <Notice>Por enquanto as mensagens saem pelo número da plataforma, com o nome do salão no início. Conecte o seu para sair do seu número.</Notice>
        ) : (
          <Notice>
            Nenhum WhatsApp conectado: as mensagens ficam como &quot;Não enviada&quot;. Clientes com o app recebem pela notificação mesmo
            assim.
          </Notice>
        )}

        {qrReady && (
          <div className="flex flex-col gap-3 rounded-xl border border-brand-200 bg-brand-50/50 p-3 dark:border-brand-900 dark:bg-brand-950/40">
            <div>
              <p className="font-medium">Conectar com QR code · recomendado</p>
              <p className="text-sm text-stone-600 dark:text-stone-400">
                Como no WhatsApp Web: leia o QR code com o celular do salão e pronto. Não precisa de conta no Facebook. Serve para
                os lembretes e para responder quem chama o salão com o link de agendamento. Evite mandar promoção em massa: o
                WhatsApp pode bloquear números que mandam muita mensagem para quem não é cliente.
              </p>
            </div>
            <QrConnect
              connected={waStatus?.provider === "qrcode" && waStatus.label.startsWith("Número")}
              label={waStatus?.provider === "qrcode" ? waStatus.label : null}
            />
          </div>
        )}

        <details className="rounded-xl border border-stone-200 p-3 dark:border-stone-800" open={!qrReady && !waStatus}>
          <summary className="cursor-pointer text-sm font-medium text-stone-500">
            {qrReady ? "Outras formas de conectar (avançado)" : "Formas de conectar"}
          </summary>
          <div className="mt-3 flex flex-col gap-3">
        <details className="rounded-xl border border-stone-200 p-3 dark:border-stone-800">
          <summary className="cursor-pointer text-sm font-medium">API oficial do WhatsApp (Meta) · precisa de conta no Facebook</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-stone-600 dark:text-stone-400">
            <li>
              No Meta Business (business.facebook.com), crie um app do tipo Empresa, adicione o produto WhatsApp e cadastre o
              número do salão. Esse número sai do WhatsApp comum/Business do celular.
            </li>
            <li>Crie um usuário do sistema e gere um token de acesso permanente com a permissão whatsapp_business_messaging.</li>
            <li>
              Em Modelos de mensagem, crie e envie para aprovação os dois modelos abaixo, em Português (BR). O sistema preenche o{" "}
              <code>{"{{1}}"}</code>. A Meta não aceita modelo que comece ou termine com o campo, por isso use um texto assim:
              <span className="mt-1 block rounded-lg bg-stone-100 p-2 font-mono text-xs dark:bg-stone-800">
                {"Mensagem da sua agenda: {{1}} Qualquer dúvida, é só responder aqui."}
              </span>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                <li>
                  <b>aviso_agenda</b> (categoria Utilidade): lembretes, vaga aberta, pesquisa e agendamento abandonado.
                </li>
                <li>
                  <b>convite_retorno</b> (categoria Marketing): campanha de retorno com cupom.
                </li>
              </ul>
            </li>
            <li>Cole aqui o ID do número, o token e o nome dos modelos aprovados.</li>
          </ol>
          <form action={saveWhatsApp} className="mt-3 grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="provider" value="meta" />
            <Field label="ID do número (Phone number ID)" name="phone_number_id" required autoComplete="off" />
            <Field label="Token de acesso permanente" name="access_token" required autoComplete="off" />
            <Field label="Modelo de utilidade" name="template" defaultValue="aviso_agenda" autoComplete="off" />
            <Field label="Modelo de marketing (retorno)" name="template_marketing" defaultValue="convite_retorno" autoComplete="off" />
            <Field label="Idioma dos modelos" name="language" defaultValue="pt_BR" />
            <div className="sm:col-span-2">
              <Button>Salvar conexão</Button>
            </div>
          </form>
        </details>

        <details className="rounded-xl border border-stone-200 p-3 dark:border-stone-800">
          <summary className="cursor-pointer text-sm font-medium text-stone-500">Z-API (não oficial, paga à parte)</summary>
          <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
            Atenção: a Z-API conecta como se fosse o WhatsApp Web e não é autorizada pelo WhatsApp. Mensagens automáticas por ela
            podem fazer o número do salão ser bloqueado. Use só se aceitar esse risco.
          </p>
          <form action={saveWhatsApp} className="mt-3 grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="provider" value="zapi" />
            <Field label="ID da instância" name="instance" required autoComplete="off" />
            <Field label="Token da instância" name="token" required autoComplete="off" />
            <Field label="Client-Token" name="client_token" autoComplete="off" hint="Em Segurança, na Z-API" />
            <div className="sm:col-span-3">
              <Button>Salvar conexão</Button>
            </div>
          </form>
        </details>

          </div>
        </details>

        <form action={sendWhatsAppTest} className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <Field label="Mandar mensagem de teste para" name="phone" type="tel" placeholder="11 99999-9999" required />
          </div>
          <GhostButton>Enviar teste</GhostButton>
        </form>
      </Card>

      <WhatsAppUsage usage={usage.error ? null : (usage.data ?? null)} action={saveWhatsAppLimit} />

      <WhatsAppAgent
        status={agent.error ? null : (agent.data ?? null)}
        webhookUrl={`${origin}/api/whatsapp/${s.slug}`}
        allowed={!off("agente_whatsapp")}
        qrMode={qrReady && waStatus?.provider !== "meta"}
      />

      {/* O que sai sozinho */}
      <form action={saveAutomations} className="flex flex-col gap-4">
        <Card className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-semibold">O que sai sozinho</h2>
          <Toggle
            name="auto_reminders"
            locked={off("lembretes")}
            label="Lembrete 24h e 2h antes (anti-falta)"
            desc="Com os botões Confirmar presença e Reagendar. Na agenda aparece ✓ para quem confirmou."
            defaultChecked={s.auto_reminders ?? true}
          />
          <Toggle
            name="auto_waitlist"
            locked={off("lista_espera")}
            label="Lista de espera"
            desc="Dia cheio: o cliente pede para ser avisado. Se alguém desmarcar, todos da lista daquele dia recebem a vaga na hora."
            defaultChecked={s.auto_waitlist ?? true}
          />
          <Toggle
            name="auto_recovery"
            locked={off("carrinho_abandonado")}
            label="Agendamento abandonado (promoção)"
            desc="Quem começou a marcar e saiu sem concluir recebe uma mensagem oferecendo ajuda (30 minutos depois). A Meta cobra como marketing."
            defaultChecked={s.auto_recovery ?? false}
          />
          <Toggle
            name="auto_nps"
            locked={off("nps")}
            label="Pesquisa depois do atendimento (nota de 1 a 5)"
            desc="Sai 1 hora depois do horário marcado como atendido. Nota 5 recebe o convite do Google; nota até 3 vira alerta só para você."
            defaultChecked={s.auto_nps ?? true}
          />
          <Field
            label="Link para avaliar o salão no Google"
            name="google_review_url"
            type="url"
            placeholder="https://g.page/r/.../review"
            defaultValue={s.google_review_url ?? ""}
            hint="No Perfil da Empresa no Google: Pedir avaliações > copiar link."
          />
        </Card>

        <Card className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-semibold">Campanha de retorno</h2>
          <Toggle
            name="auto_return"
            locked={off("campanhas_retorno")}
            label="Chamar de volta quem sumiu"
            desc="Só para clientes que aceitam mensagens e não têm horário marcado. Sai entre 10h e 19h. A Meta cobra como marketing."
            defaultChecked={s.auto_return ?? false}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="1º convite após (dias sem vir)"
              name="return_days_first"
              type="number"
              min={7}
              max={365}
              defaultValue={s.return_days_first ?? 30}
            />
            <Field
              label="2º convite após (dias)"
              name="return_days_second"
              type="number"
              min={8}
              max={730}
              defaultValue={s.return_days_second ?? 45}
              hint="Deixe vazio para mandar só um."
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="coupon_on" defaultChecked={!!s.return_coupon} className="h-4 w-4 accent-emerald-600" />
            Mandar um cupom junto
          </label>
          <Field
            label="Cupom"
            name="return_coupon"
            maxLength={140}
            placeholder="10% de desconto na próxima visita com o cupom VOLTEI (até 15 dias)"
            defaultValue={s.return_coupon ?? ""}
            hint="O cliente mostra o cupom no balcão e você dá o desconto na hora."
          />
        </Card>

        <div className="sticky bottom-20 z-10 flex justify-end md:bottom-4">
          <Button className="shadow-lg">Salvar automações</Button>
        </div>
      </form>

      {/* Lista de espera */}
      {!off("lista_espera") && (
      <Card className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-semibold">Lista de espera</h2>
        {(waitlist ?? []).length === 0 ? (
          <p className="text-sm text-stone-500">Ninguém esperando vaga agora.</p>
        ) : (
          <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {(waitlist ?? []).map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <b>{w.client?.name ?? "Cliente"}</b> · {w.service?.name} · {w.professional?.name ?? "qualquer profissional"}
                  <span className="block text-stone-500">
                    {w.day.split("-").reverse().join("/")} · {w.client ? phoneText(w.client.phone) : ""}
                    {w.notified_count ? ` · avisado ${w.notified_count}x` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      )}

      {/* Histórico */}
      <Card className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-semibold">Últimas mensagens</h2>
        {(outbox ?? []).length === 0 ? (
          <p className="text-sm text-stone-500">Nenhuma mensagem automática ainda.</p>
        ) : (
          <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {(outbox ?? []).map((m) => {
              const [label, cls] = STATUS[m.status] ?? [m.status, ""];
              return (
                <li key={m.id} className="flex flex-col gap-1 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className={cls}>{label}</Badge>
                    <span className="font-medium">{KIND[m.kind] ?? m.kind}</span>
                    <span className="text-stone-500">
                      {m.client?.name ?? phoneText(m.phone)} · {fmtDateTime(m.created_at)}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-stone-600 dark:text-stone-400">{m.body.replace("{{link}}", "🔗")}</p>
                  {m.error && m.status !== "sent" && <p className="text-xs text-rose-600">{m.error}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </main>
  );
}
