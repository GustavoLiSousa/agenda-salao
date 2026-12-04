import Link from "next/link";
import { PushSettings } from "@/components/avisos";
import { Card, GhostButton, Notice, PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/lib/admin";
import { vapidPublicKey } from "@/lib/push";
import { requireSalon } from "@/lib/session";
import { sendTest } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Avisos | Agenda Inteligente" };

type Row = { id: number; kind: string; title: string; body: string; url: string; created_at: string; read_at: string | null };

/** Ícone e cor de cada tipo de aviso. Os que pedem atenção ganham um brilho leve. */
const KIND: Record<string, { icon: string; tone: string; attention?: boolean }> = {
  novo: { icon: "📅", tone: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  remarcado: { icon: "🔁", tone: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200" },
  desmarcado: {
    icon: "✖",
    tone: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-200",
    attention: true,
  },
  avaliacao: { icon: "⭐", tone: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-200", attention: true },
  pacote: { icon: "📦", tone: "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-950 dark:text-fuchsia-200", attention: true },
  nota_baixa: { icon: "⚠️", tone: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-200", attention: true },
  lembrete: { icon: "⏰", tone: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200" },
  vaga: { icon: "🟢", tone: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  retorno: { icon: "💌", tone: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200" },
  carrinho: { icon: "🛒", tone: "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300" },
  falha: { icon: "🛠️", tone: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-200", attention: true },
  suporte: { icon: "🆘", tone: "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-950 dark:text-fuchsia-200", attention: true },
  teste: { icon: "🔔", tone: "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300" },
};

function Item({ r, fresh, i }: { r: Row; fresh: boolean; i: number }) {
  const k = KIND[r.kind] ?? KIND.teste;
  return (
    <li className={fresh ? "notif-pop" : ""} style={fresh ? { animationDelay: `${i * 60}ms` } : undefined}>
      <Link
        href={r.url}
        className={`flex items-start gap-3 rounded-2xl border px-3.5 py-3 transition hover:bg-stone-50 dark:hover:bg-stone-800/50 ${
          fresh
            ? `border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900 ${k.attention ? "soft-glow" : ""}`
            : "border-transparent"
        }`}
      >
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base ${k.tone}`} aria-hidden>
          <span className={fresh && r.kind === "avaliacao" ? "star-pulse" : ""}>{k.icon}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block break-words ${fresh ? "font-semibold" : "font-medium text-stone-700 dark:text-stone-300"}`}>
            {r.title}
          </span>
          <span className="block break-words text-sm text-stone-600 dark:text-stone-400">{r.body}</span>
          <span className="mt-0.5 block text-xs text-stone-400">{fmtDateTime(r.created_at)}</span>
        </span>
      </Link>
    </li>
  );
}

export default async function AvisosPage({ searchParams }: { searchParams: Promise<{ teste?: string; erro?: string }> }) {
  const q = await searchParams;
  const { supabase } = await requireSalon();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, kind, title, body, url, created_at, read_at")
    .order("created_at", { ascending: false })
    .limit(80)
    .returns<Row[]>();
  const rows = data ?? [];
  const unread = rows.filter((r) => !r.read_at);
  const history = rows.filter((r) => r.read_at);
  // abriu a tela: os avisos contam como vistos (continuam destacados nesta visita)
  if (unread.length) await supabase.rpc("mark_notifications_read");
  const pushKey = vapidPublicKey();

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-5 pb-10">
      <PageHeader title="Avisos" subtitle={unread.length ? `${unread.length} novo${unread.length === 1 ? "" : "s"}` : "Tudo em dia"} />
      {q.teste && <Notice kind="success">Aviso de teste enviado. Se os avisos estão ligados, ele chega no celular em alguns segundos.</Notice>}
      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {error && (
        <Notice kind="error">
          Os avisos ainda não foram ativados no banco de dados. Peça para o administrador rodar o arquivo de ativação dos avisos.
        </Notice>
      )}

      {/* Só o que é novo fica à vista */}
      {unread.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {unread.map((r, i) => (
            <Item key={r.id} r={r} fresh i={i} />
          ))}
        </ul>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-stone-300 px-4 py-10 text-center dark:border-stone-700">
          <span className="text-3xl" aria-hidden>
            ✨
          </span>
          <p className="text-sm text-stone-500">Nenhum aviso novo. Quando algo acontecer, aparece aqui.</p>
        </div>
      )}

      {/* Histórico: escondido até a pessoa pedir */}
      {history.length > 0 && (
        <details className="group rounded-2xl border border-stone-200/80 bg-white dark:border-stone-800 dark:bg-stone-900">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium">
            <span>Ver histórico ({history.length})</span>
            <span className="text-stone-400 transition group-open:rotate-90">›</span>
          </summary>
          <ul className="flex flex-col gap-0.5 border-t border-stone-100 p-2 dark:border-stone-800">
            {history.map((r, i) => (
              <Item key={r.id} r={r} fresh={false} i={i} />
            ))}
          </ul>
        </details>
      )}

      {/* Configuração do celular e explicação: recolhidas */}
      <details className="group rounded-2xl border border-stone-200/80 bg-white dark:border-stone-800 dark:bg-stone-900">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium">
          <span>⚙️ Receber avisos no celular</span>
          <span className="text-stone-400 transition group-open:rotate-90">›</span>
        </summary>
        <div className="flex flex-col gap-4 border-t border-stone-100 p-4 dark:border-stone-800">
          {pushKey ? (
            <PushSettings publicKey={pushKey} />
          ) : (
            <Notice>
              As notificações no celular ainda não foram configuradas no servidor. Com o painel aberto, os avisos já chegam
              aqui com som.
            </Notice>
          )}
          <Card>
            <h2 className="font-semibold">Como os avisos funcionam</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-600 dark:text-stone-400">
              <li>Você recebe os avisos dos horários marcados com você. Se o profissional não tem login, o dono do salão recebe.</li>
              <li>O dono também recebe as avaliações dos clientes e as vendas de pacote feitas pela equipe.</li>
              <li>Ative em cada aparelho que você usa (celular, computador do balcão…).</li>
            </ul>
          </Card>
          <form action={sendTest}>
            <GhostButton>Enviar aviso de teste</GhostButton>
          </form>
        </div>
      </details>
    </main>
  );
}
