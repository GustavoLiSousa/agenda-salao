import Link from "next/link";
import { Badge, Card, Notice, PageHeader } from "@/components/ui";
import { ADMIN_STATUS_LABEL, CLOSED, TONE_CLASS, fmtWhen, statusOf, supportError, waitingAdmin, type Ticket } from "@/lib/support";
import { requireAdmin } from "@/lib/session";
import { FalhasList } from "./falhas-list";
import { FixText } from "./fix-text";

export const metadata = { title: "Suporte | Administração" };

export default async function AdminSuporte({ searchParams }: { searchParams: Promise<{ tipo?: string; ver?: string }> }) {
  const { tipo, ver } = await searchParams;
  const tab = tipo === "ideia" || tipo === "falha" || tipo === "texto" ? tipo : "problema";
  const kind = tab === "ideia" ? "ideia" : "problema";
  const todos = ver === "todos";
  const { supabase } = await requireAdmin();
  let query = supabase.from("support_tickets").select("*").eq("kind", kind).order("last_message_at", { ascending: false }).limit(200);
  if (!todos) query = query.not("status", "in", `(${CLOSED.join(",")})`);
  const [{ data, error }, { data: counts }, { count: openErrors }, { data: licenses }, { data: plans }] = await Promise.all([
    query.returns<Ticket[]>(),
    supabase.from("support_tickets").select("kind, status, last_author").returns<Pick<Ticket, "kind" | "status" | "last_author">[]>(),
    supabase.from("app_errors").select("id", { count: "exact", head: true }).is("resolved_at", null),
    supabase
      .from("salon_licenses")
      .select("salon_id, plan_key, extra_features")
      .returns<{ salon_id: string; plan_key: string | null; extra_features: string[] | null }[]>(),
    supabase.from("plans").select("key, features").returns<{ key: string; features: string[] }[]>(),
  ]);
  // salões com "Suporte prioritário" no plano (ou como extra): vão para o topo
  const priority = new Set(
    (licenses ?? [])
      .filter(
        (l) =>
          !!l.plan_key &&
          [...((plans ?? []).find((p) => p.key === l.plan_key)?.features ?? []), ...(l.extra_features ?? [])].includes(
            "suporte_prioritario",
          ),
      )
      .map((l) => l.salon_id),
  );
  const isPriority = (t: Ticket) => !!t.salon_id && priority.has(t.salon_id);
  const pending = (k: string) =>
    (counts ?? []).filter((t) => t.kind === k && t.last_author === "usuario" && !CLOSED.includes(t.status)).length;
  // quem está esperando o suporte aparece primeiro
  const list = [...(data ?? [])].sort(
    (a, b) =>
      Number(waitingAdmin(b) && isPriority(b)) - Number(waitingAdmin(a) && isPriority(a)) ||
      Number(waitingAdmin(b)) - Number(waitingAdmin(a)),
  );
  const href = (k: string, all: boolean) => `/admin/suporte?tipo=${k}${all ? "&ver=todos" : ""}`;

  return (
    <main className="flex flex-col gap-4">
      <PageHeader
        title="Suporte"
        subtitle="Chamados, ideias e falhas do app numa tela só."
        actions={
          tab !== "texto" && (
            <Link href={href(tab, !todos)} className="text-sm text-brand-700 dark:text-brand-300">
              {todos ? "Ver só os em aberto" : "Ver também os encerrados"}
            </Link>
          )
        }
      />
      <div className="flex flex-wrap gap-2">
        {(["problema", "ideia", "falha", "texto"] as const).map((k) => {
          const n = k === "falha" ? (openErrors ?? 0) : k === "texto" ? 0 : pending(k);
          return (
            <Link
              key={k}
              href={href(k, todos)}
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium ${
                tab === k
                  ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
                  : "border border-stone-200 text-stone-600 dark:border-stone-700 dark:text-stone-300"
              }`}
            >
              {{ problema: "Problemas", ideia: "Ideias", falha: "Falhas do app", texto: "Texto para correção" }[k]}
              {n > 0 && <span className="rounded-full bg-fuchsia-600 px-1.5 text-xs font-semibold text-white">{n}</span>}
            </Link>
          );
        })}
      </div>
      {tab === "falha" && <FalhasList todas={todos} />}
      {tab === "texto" && <FixText />}
      {(tab === "problema" || tab === "ideia") && error && <Notice kind="error">{supportError(error.message)}</Notice>}
      {(tab === "problema" || tab === "ideia") && (
      <Card className="p-0">
        {list.length === 0 ? (
          <p className="px-4 py-6 text-sm text-stone-500">
            {kind === "problema" ? "Nenhum chamado" : "Nenhuma ideia"} {todos ? "ainda" : "em aberto"}. 🎉
          </p>
        ) : (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {list.map((t) => {
              const st = statusOf(t.status);
              const waiting = waitingAdmin(t);
              return (
                <li key={t.id}>
                  <Link href={`/admin/suporte/${t.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-stone-50 dark:hover:bg-stone-800/50">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 font-medium">
                        {waiting && <span className="h-2 w-2 shrink-0 rounded-full bg-fuchsia-600" aria-label="Esperando resposta" />}
                        <span className="truncate">{t.title}</span>
                        {isPriority(t) && (
                          <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            ⭐ Prioritário
                          </span>
                        )}
                      </p>
                      <p className="break-words text-xs text-stone-500">
                        #{t.id} · {t.author_name ?? t.author_email ?? "Sem nome"}
                        {t.author_role ? ` (${t.author_role})` : ""}
                        {t.salon_name ? ` · ${t.salon_name}` : ""} · {fmtWhen(t.last_message_at)}
                      </p>
                      {waiting && <p className="text-xs font-medium text-fuchsia-700 dark:text-fuchsia-300">Esperando sua resposta</p>}
                    </div>
                    <Badge className={TONE_CLASS[st.tone]}>{ADMIN_STATUS_LABEL[t.status] ?? st.label}</Badge>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      )}
    </main>
  );
}
