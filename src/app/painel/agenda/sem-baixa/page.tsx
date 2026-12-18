import Link from "next/link";
import { Notice } from "@/components/ui";
import { loadPending } from "@/lib/caixa";
import { formatPrice } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireSalon } from "@/lib/session";
import { dayKey, formatTime, shortDay, todayIn } from "@/lib/time";
import { setStatus } from "../actions";

export const metadata = { title: "Sem baixa | Agenda Inteligente" };

/**
 * Atendimentos que já terminaram e ainda não tiveram a baixa do pagamento.
 * O profissional fecha quando quiser: na hora, no fim do dia ou no dia seguinte.
 */
export default async function SemBaixaPage({
  searchParams,
}: {
  searchParams: Promise<{ ver?: string; ok?: string; erro?: string }>;
}) {
  const q = await searchParams;
  const { supabase, membership } = await requireSalon();
  const salon = membership.salon;
  const tz = salon.timezone;
  const today = todayIn(tz);
  const all = can(membership, "agenda_equipe");
  const myPro = membership.professional_id;
  // quem vê a equipe pode filtrar só os seus (se também atende)
  const onlyMine = !all || (q.ver === "meus" && !!myPro);
  const showMoney = can(membership, "faturamento") || !all;
  const list = await loadPending(supabase, salon.id, onlyMine);

  const days = [...new Set(list.map((r) => dayKey(r.starts_at, tz)))];
  const dayTitle = (d: string) => (d === today ? "Hoje" : shortDay(d));
  const total = list.reduce((n, r) => n + r.price_cents, 0);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link href="/painel/agenda" className="text-sm text-stone-500">
          ‹ Agenda
        </Link>
        <h1 className="font-display text-3xl font-semibold">Sem baixa</h1>
        <p className="text-sm text-stone-500">
          Atendimentos que já terminaram e ainda não tiveram o pagamento registrado. Feche quando puder: agora, no fim do
          dia ou amanhã.
        </p>
      </div>
      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {q.ok === "baixa" && <Notice>Baixa registrada.</Notice>}

      {all && myPro && (
        <div className="flex w-fit gap-1 rounded-full border border-stone-200 bg-white p-1 text-sm dark:border-stone-800 dark:bg-stone-900">
          {[
            { k: "", label: "Salão todo" },
            { k: "meus", label: "Só os meus" },
          ].map((t) => (
            <Link
              key={t.k}
              href={t.k ? `/painel/agenda/sem-baixa?ver=${t.k}` : "/painel/agenda/sem-baixa"}
              className={`rounded-full px-4 py-1.5 font-semibold ${
                (q.ver === "meus") === !!t.k
                  ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
                  : "text-stone-600 dark:text-stone-300"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </div>
      )}

      {list.length === 0 ? (
        <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-6 text-center text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          ✓ Tudo em dia. Nenhum atendimento sem baixa.
        </p>
      ) : (
        <>
          <p className="text-sm">
            <b>{list.length}</b> {list.length === 1 ? "atendimento" : "atendimentos"}
            {showMoney ? ` · ${formatPrice(total)} a registrar` : ""}
          </p>
          {days.map((d) => (
            <section key={d} className="flex flex-col gap-2">
              <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-stone-500">{dayTitle(d)}</h2>
              <ul className="flex flex-col gap-2">
                {list
                  .filter((r) => dayKey(r.starts_at, tz) === d)
                  .map((r) => {
                    const who = r.for_name ? `${r.for_name} (de ${r.client_name.split(/\s+/)[0]})` : r.client_name;
                    return (
                      <li
                        key={r.id}
                        className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-white px-3 py-2.5 dark:border-amber-900/60 dark:bg-stone-900"
                      >
                        <span className="w-12 shrink-0 font-mono text-sm font-semibold tabular-nums">
                          {r.walk_in ? "⚡" : formatTime(r.starts_at, tz)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <b className="block truncate text-sm">{who}</b>
                          <span className="block truncate text-xs text-stone-500">
                            {r.service_name}
                            {showMoney ? ` · ${formatPrice(r.price_cents)}` : ""}
                            {!onlyMine && r.professional_name ? ` · ${r.professional_name}` : ""}
                            {r.status === "confirmed" ? " · não marcado como atendido" : ""}
                          </span>
                        </span>
                        {r.status === "confirmed" && !r.walk_in && (
                          <form action={setStatus} className="shrink-0">
                            <input type="hidden" name="id" value={r.id} />
                            <input type="hidden" name="status" value="no_show" />
                            <input type="hidden" name="return_to" value="/painel/agenda/sem-baixa" />
                            <button className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs dark:border-stone-700">
                              Faltou
                            </button>
                          </form>
                        )}
                        <Link
                          href={`/painel/agenda?data=${d}&prof=${r.professional_id}&baixa=${r.id}&volta=sem-baixa`}
                          scroll={false}
                          className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          💰 Dar baixa
                        </Link>
                      </li>
                    );
                  })}
              </ul>
            </section>
          ))}
        </>
      )}
    </main>
  );
}
