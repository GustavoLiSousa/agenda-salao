import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, PageHeader } from "@/components/ui";
import { FEATURES, cheapestPlanWith, hasFeature, type Plan } from "@/lib/plans";
import { getSalonPlan, requireUser } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

/** Tela de "recurso de outro plano", no lugar da página bloqueada. */
async function PlanLock({ feature, title }: { feature: string; title: string }) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("plans")
    .select("name, features, sort_order")
    .eq("active", true)
    .returns<Pick<Plan, "name" | "features" | "sort_order">[]>();
  const planName = cheapestPlanWith(data ?? [], feature);
  const f = FEATURES.find((x) => x.key === feature);
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <PageHeader title={title} />
      <Card className="flex flex-col items-center gap-3 py-10 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-fuchsia-100 text-2xl dark:bg-fuchsia-950">🔒</span>
        <h2 className="font-display text-xl font-semibold">{f?.label ?? title} não está no seu plano</h2>
        {f && <p className="max-w-md text-sm text-stone-500">{f.desc}</p>}
        <p className="max-w-md text-sm text-stone-600 dark:text-stone-300">
          {planName ? (
            <>
              Disponível a partir do plano <strong>{planName}</strong>.
            </>
          ) : (
            "Fale com o suporte para liberar."
          )}
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <Link href="/planos" className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white dark:bg-stone-100 dark:text-stone-900">
            Ver os planos
          </Link>
          <Link href="/painel/configuracoes#plano" className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium dark:border-stone-700">
            Meu plano
          </Link>
        </div>
      </Card>
    </main>
  );
}

/**
 * Devolve a tela de bloqueio se o plano do salão não tiver o recurso; senão, null.
 * Só o dono vê o cadeado (é ele quem muda de plano). A equipe nem sabe que a
 * tela existe: volta para o início (ou para `staffHref`).
 */
export async function lockedFeature(salonId: string, feature: string, title: string, staffHref = "/painel") {
  const plan = await getSalonPlan(salonId);
  if (hasFeature(plan, feature)) return null;
  const { membership } = await requireUser();
  if (membership?.role !== "owner") redirect(staffHref);
  return <PlanLock feature={feature} title={title} />;
}

/** Quem está logado é o dono do salão atual? (para mostrar cadeados só a ele) */
export async function isOwner() {
  const { membership } = await requireUser();
  return membership?.role === "owner";
}
