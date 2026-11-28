import Link from "next/link";
import { Badge, Card, Notice, PageHeader } from "@/components/ui";
import { fmtDateTime, type AppError } from "@/lib/admin";
import { requireAdmin } from "@/lib/session";
import { toggleResolved } from "./actions";

export const metadata = { title: "Falhas | Administração" };

export default async function AdminFalhas({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const { ver } = await searchParams;
  const todas = ver === "todas";
  const { supabase } = await requireAdmin();
  let query = supabase.from("app_errors").select("*").order("last_seen", { ascending: false }).limit(100);
  if (!todas) query = query.is("resolved_at", null);
  const { data, error } = await query.returns<AppError[]>();

  return (
    <main className="flex flex-col gap-4">
      <PageHeader
        title="Falhas"
        subtitle="Erros que aconteceram nas telas do app. A mesma falha repetida aparece uma vez, com a contagem."
        actions={
          <Link href={todas ? "/admin/falhas" : "/admin/falhas?ver=todas"} className="text-sm text-brand-700 dark:text-brand-300">
            {todas ? "Ver só as abertas" : "Ver também as resolvidas"}
          </Link>
        }
      />
      {error && <Notice kind="error">Não consegui carregar: {error.message}</Notice>}
      <Card className="p-0">
        {(data ?? []).length === 0 ? (
          <p className="px-4 py-6 text-sm text-stone-500">Nenhuma falha {todas ? "registrada" : "aberta"}. 🎉</p>
        ) : (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {(data ?? []).map((e) => (
              <li key={e.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      className={
                        e.source === "servidor"
                          ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                      }
                    >
                      {e.source === "servidor" ? "Servidor" : "Celular/navegador"}
                    </Badge>
                    <span className="text-xs text-stone-500">{e.occurrences}× · última {fmtDateTime(e.last_seen)}</span>
                    {e.resolved_at && <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">Resolvida</Badge>}
                  </div>
                  <p className="mt-1 break-words text-sm font-medium">{e.message}</p>
                  <p className="break-all text-xs text-stone-500">
                    Página: {e.path ?? "—"}
                    {e.digest ? ` · código ${e.digest}` : ""} · primeira vez {fmtDateTime(e.first_seen)}
                  </p>
                </div>
                <form action={toggleResolved}>
                  <input type="hidden" name="id" value={e.id} />
                  <input type="hidden" name="resolved" value={e.resolved_at ? "0" : "1"} />
                  {todas && <input type="hidden" name="ver" value="todas" />}
                  <button className="rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-medium dark:border-stone-700">
                    {e.resolved_at ? "Reabrir" : "Marcar resolvida"}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </main>
  );
}
