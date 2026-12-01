import Link from "next/link";
import { PushSettings } from "@/components/avisos";
import { Card, GhostButton, Notice, PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/lib/admin";
import { vapidPublicKey } from "@/lib/push";
import { requireSalon } from "@/lib/session";
import { sendTest } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Avisos | Agenda Salão" };

type Row = { id: number; kind: string; title: string; body: string; url: string; created_at: string; read_at: string | null };

const DOT: Record<string, string> = {
  novo: "bg-emerald-500",
  remarcado: "bg-amber-500",
  desmarcado: "bg-rose-500",
  teste: "bg-stone-400",
};

export default async function AvisosPage({ searchParams }: { searchParams: Promise<{ teste?: string; erro?: string }> }) {
  const q = await searchParams;
  const { supabase } = await requireSalon();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, kind, title, body, url, created_at, read_at")
    .order("created_at", { ascending: false })
    .limit(50)
    .returns<Row[]>();
  const rows = data ?? [];
  // abriu a tela: os avisos contam como vistos
  if (rows.some((r) => !r.read_at)) await supabase.rpc("mark_notifications_read");
  const pushKey = vapidPublicKey();

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-5 pb-10">
      <PageHeader
        title="Avisos"
        subtitle="Novos agendamentos, remarcações e desmarcações dos seus horários."
        actions={
          <form action={sendTest}>
            <GhostButton>Enviar aviso de teste</GhostButton>
          </form>
        }
      />
      {q.teste && <Notice kind="success">Aviso de teste enviado. Se os avisos estão ligados, ele chega no celular em alguns segundos.</Notice>}
      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {error && (
        <Notice kind="error">
          Os avisos ainda não foram ativados no banco de dados. Peça para o administrador rodar o arquivo de ativação dos avisos.
        </Notice>
      )}

      {pushKey ? (
        <PushSettings publicKey={pushKey} />
      ) : (
        <Notice>
          As notificações no celular ainda não foram configuradas no servidor. Com o painel aberto, os avisos já chegam aqui com som.
        </Notice>
      )}

      <Card className="p-0">
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-stone-500">Nenhum aviso ainda. Quando um cliente marcar ou desmarcar, aparece aqui.</p>
        ) : (
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={r.url} className="flex items-start gap-3 px-4 py-3 hover:bg-stone-50 dark:hover:bg-stone-800/50">
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[r.kind] ?? DOT.teste}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className={`block break-words ${r.read_at ? "font-medium" : "font-semibold"}`}>{r.title}</span>
                    <span className="block break-words text-sm text-stone-600 dark:text-stone-400">{r.body}</span>
                  </span>
                  <span className="shrink-0 text-xs text-stone-500">{fmtDateTime(r.created_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">Como os avisos funcionam</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-600 dark:text-stone-400">
          <li>Você recebe os avisos dos horários marcados com você. Se o profissional não tem login, o dono do salão recebe.</li>
          <li>Desmarcação chega na hora e fica na tela até você ver, para dar tempo de oferecer o horário para outro cliente.</li>
          <li>Ative em cada aparelho que você usa (celular, computador do balcão…).</li>
        </ul>
      </Card>
    </main>
  );
}
