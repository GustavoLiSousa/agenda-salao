import Link from "next/link";
import { Badge, Card, Notice, PageHeader, Stat } from "@/components/ui";
import { TONE, fmtDate, fmtDateTime, monthlyCents, type AdminSalon, type AppError, listRpc } from "@/lib/admin";
import { formatPrice } from "@/lib/format";
import { paymentSituation } from "@/lib/license";
import { rolesOf, type AdminUser } from "@/lib/roles";
import { requireAdmin } from "@/lib/session";

export default async function AdminHome() {
  const { supabase } = await requireAdmin();
  const [salons, users, errors] = await Promise.all([
    listRpc<AdminSalon>(supabase, "admin_salons"),
    listRpc<AdminUser>(supabase, "admin_users"),
    supabase
      .from("app_errors")
      .select("*")
      .is("resolved_at", null)
      .order("last_seen", { ascending: false })
      .limit(5)
      .returns<AppError[]>(),
  ]);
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
      <PageHeader title="Resumo da plataforma" subtitle="Licenças, cadastros e falhas de todos os salões." />
      {failed && <Notice kind="error">Não consegui carregar os dados: {failed.message}</Notice>}

      <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 lg:grid-cols-4">
        <Stat label="Salões" value={list.length} hint={`${list.filter((s) => s.status === "ativa").length} com licença ativa`} />
        <Stat label="Recebe por mês" value={formatPrice(monthly)} hint="Licenças ativas" />
        <Stat label="Atrasados" value={late.length} hint={soon.length ? `${soon.length} vencem em até 7 dias` : "Nenhum vencendo"} />
        <Stat label="Falhas abertas" value={openErrors.length >= 5 ? "5+" : openErrors.length} hint="Para o suporte" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
          <Link href="/admin/falhas" className="text-sm text-brand-700 dark:text-brand-300">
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
    </main>
  );
}
