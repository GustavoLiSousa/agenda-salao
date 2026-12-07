import Link from "next/link";
import { Badge, Card, Notice, PageHeader, Stat } from "@/components/ui";
import { TONE, fmtDate, fmtDateTime, monthlyCents, type AdminSalon, type AppError, listRpc } from "@/lib/admin";
import { formatPrice } from "@/lib/format";
import { paymentSituation } from "@/lib/license";
import { rolesOf, type AdminUser } from "@/lib/roles";
import { requireAdmin } from "@/lib/session";
import { supportCounts } from "@/lib/support";
import { vapidPublicKey } from "@/lib/push";
import { PushSettings } from "@/components/avisos";

function Urgent({ href, label, value, hint, hot }: { href: string; label: string; value: number | string; hint: string; hot: boolean }) {
  return (
    <Link
      href={href}
      className={`flex min-w-0 flex-col rounded-2xl border p-4 transition hover:-translate-y-0.5 ${
        hot
          ? "border-rose-200 bg-gradient-to-br from-rose-50 to-amber-50 dark:border-rose-900 dark:from-rose-950/60 dark:to-amber-950/40"
          : "border-stone-200/80 bg-white dark:border-stone-800 dark:bg-stone-900"
      }`}
    >
      <span className="text-xs font-medium uppercase tracking-wider text-stone-500">{label}</span>
      <span className={`mt-1 font-display text-3xl font-semibold ${hot ? "text-rose-700 dark:text-rose-300" : ""}`}>{value}</span>
      <span className="mt-0.5 text-xs text-stone-500">{hint} ›</span>
    </Link>
  );
}

export default async function AdminHome() {
  const { supabase } = await requireAdmin();
  const [salons, users, errors, errorCount, support] = await Promise.all([
    listRpc<AdminSalon>(supabase, "admin_salons"),
    listRpc<AdminUser>(supabase, "admin_users"),
    supabase
      .from("app_errors")
      .select("*")
      .is("resolved_at", null)
      .order("last_seen", { ascending: false })
      .limit(5)
      .returns<AppError[]>(),
    supabase.from("app_errors").select("id", { count: "exact", head: true }).is("resolved_at", null),
    supportCounts(supabase),
  ]);
  const pushKey = vapidPublicKey();
  const emailOn = Boolean(process.env.RESEND_API_KEY?.trim() && process.env.ADMIN_ALERT_EMAIL?.trim());
  const whatsOn = Boolean(process.env.ADMIN_ALERT_WHATSAPP?.trim());
  const failed = salons.error ?? users.error;
  const list = salons.data ?? [];
  const withSit = list.map((s) => ({ s, sit: paymentSituation(s) }));
  const late = withSit.filter((x) => x.sit.key === "atrasado" || x.sit.key === "suspensa");
  const soon = withSit.filter((x) => x.sit.key === "vence-hoje" || x.sit.key === "vence-logo");
  const monthly = list
    .filter((s) => s.status === "ativa")
    .reduce((sum, s) => sum + monthlyCents(s.price_cents, s.cycle), 0);
  const count = { owner: 0, professional: 0, client: 0 };
  for (const u of users.data ?? []) for (const r of rolesOf(u)) if (r in count) count[r as keyof typeof count]++;
  const openErrors = errors.data ?? [];

  return (
    <main className="flex flex-col gap-5">
      <PageHeader
        title="Resumo da plataforma"
        subtitle="O que precisa de você agora, e depois os números de todos os salões."
        actions={
          <Link
            href="/admin/suporte?tipo=texto"
            className="rounded-xl bg-stone-900 px-3.5 py-2 text-sm font-semibold text-white dark:bg-stone-100 dark:text-stone-900"
          >
            Gerar relatório para correção
          </Link>
        }
      />
      {failed && <Notice kind="error">Não consegui carregar os dados: {failed.message}</Notice>}

      <h2 className="-mb-2 text-sm font-semibold text-stone-500">Precisa de você agora</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Urgent href="/admin/suporte?tipo=falha" label="Falhas abertas" value={errorCount.count ?? 0} hint="Ver falhas" hot={(errorCount.count ?? 0) > 0} />
        <Urgent href="/admin/suporte" label="Chamados esperando" value={support.pendingAdmin} hint="Responder" hot={support.pendingAdmin > 0} />
        <Urgent href="/admin/saloes" label="Licenças atrasadas" value={late.length} hint="Cobrar" hot={late.length > 0} />
        <Urgent href="/admin/saloes" label="Vencem em 7 dias" value={soon.length} hint="Avisar" hot={false} />
      </div>

      <h2 className="-mb-2 text-sm font-semibold text-stone-500">Números da plataforma</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Salões" value={list.length} hint={`${list.filter((s) => s.status === "ativa").length} com licença ativa`} />
        <Stat label="Recebe por mês" value={formatPrice(monthly)} hint="Licenças ativas" />
        <Stat label="Proprietários" value={count.owner} />
        <Stat label="Profissionais" value={count.professional} />
        <Stat label="Clientes" value={count.client} />
      </div>

      <Card className="p-0">
        <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3 dark:border-stone-800">
          <h2 className="font-display text-lg font-semibold">Cobranças que precisam de atenção</h2>
          <Link href="/admin/saloes" className="text-sm text-brand-700 dark:text-brand-300">
            Ver todos ›
          </Link>
        </div>
        {late.length + soon.length === 0 ? (
          <p className="px-4 py-6 text-sm text-stone-500">Tudo em dia. Nenhuma licença atrasada ou vencendo nos próximos 7 dias.</p>
        ) : (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {[...late, ...soon].map(({ s, sit }) => (
              <li key={s.id}>
                <Link href={`/admin/saloes/${s.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50 dark:hover:bg-stone-800/50">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{s.name}</p>
                    <p className="break-words text-xs text-stone-500">
                      Vencimento {fmtDate(s.next_due)} · {s.price_cents ? formatPrice(s.price_cents) : "valor não definido"}
                    </p>
                  </div>
                  <Badge className={TONE[sit.tone]}>{sit.label}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-0">
        <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3 dark:border-stone-800">
          <h2 className="font-display text-lg font-semibold">Últimas falhas</h2>
          <Link href="/admin/suporte?tipo=falha" className="text-sm text-brand-700 dark:text-brand-300">
            Ver todas ›
          </Link>
        </div>
        {openErrors.length === 0 ? (
          <p className="px-4 py-6 text-sm text-stone-500">Nenhuma falha registrada. 🎉</p>
        ) : (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {openErrors.map((e) => (
              <li key={e.id} className="px-4 py-3">
                <p className="line-clamp-2 text-sm font-medium">{e.message}</p>
                <p className="break-all text-xs text-stone-500">
                  {e.path ?? "—"} · {e.occurrences}× · última {fmtDateTime(e.last_seen)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="flex flex-col gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">Alertas na hora</h2>
          <p className="text-sm text-stone-500">
            Falha nova, chamado ou sugestão chegam para você no mesmo instante, por estes caminhos:
          </p>
        </div>
        <ul className="flex flex-col gap-1.5 text-sm">
          <li>{pushKey ? "✅" : "⚪"} Celular (aviso do app): {pushKey ? "ative abaixo neste aparelho" : "falta configurar os avisos (VAPID) na Vercel"}</li>
          <li>{emailOn ? "✅" : "⚪"} E-mail: {emailOn ? "ligado" : "falta RESEND_API_KEY e ADMIN_ALERT_EMAIL na Vercel"}</li>
          <li>{whatsOn ? "✅" : "⚪"} WhatsApp: {whatsOn ? "ligado (número da plataforma)" : "falta ADMIN_ALERT_WHATSAPP na Vercel"}</li>
        </ul>
        {pushKey && <PushSettings publicKey={pushKey} />}
      </Card>
    </main>
  );
}
