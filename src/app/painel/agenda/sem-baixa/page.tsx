import Link from "next/link";
import { Notice } from "@/components/ui";
import { loadPending } from "@/lib/caixa";
import { formatPrice } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireSalon } from "@/lib/session";
import { dayKey, formatTime, shortDay, todayIn } from "@/lib/time";
import { SemBaixaLista } from "./lista";

export const metadata = { title: "Sem baixa | Agenda Inteligente" };

/**
 * Atendimentos que já terminaram e ainda não tiveram a baixa do pagamento.
 * O profissional fecha quando quiser: na hora, no fim do dia ou no dia seguinte.
 */
export default async function SemBaixaPage({
  searchParams,
}: {
  searchParams: Promise<{ ver?: string; ok?: string; erro?: string; n?: string }>;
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
      {q.ok === "baixa_massa" && (
        <Notice>
          {Number(q.n) === 1 ? "1 baixa registrada." : `${Number(q.n) || "As"} baixas registradas de uma vez.`}
        </Notice>
      )}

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
          <SemBaixaLista
            rows={list.map((r) => ({ ...r, day: dayKey(r.starts_at, tz), time: formatTime(r.starts_at, tz) }))}
            days={days.map((d) => ({ key: d, title: dayTitle(d) }))}
            showMoney={showMoney}
            showPro={!onlyMine}
          />
        </>
      )}
    </main>
  );
}
