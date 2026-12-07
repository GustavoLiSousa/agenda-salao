"use client";

import { useState } from "react";
import { Select } from "@/components/ui";
import { formatPrice } from "@/lib/format";
import { FEATURE_GROUPS, FEATURES } from "@/lib/plans";

type PlanOption = { key: string; name: string; price_month_cents: number; active: boolean; features: string[] };

/**
 * Plano do salão + recursos extras negociados só para ele. O que o plano já
 * libera aparece marcado e travado; o resto pode ser liberado à parte, sem
 * mexer no plano (os outros salões do mesmo plano não mudam).
 */
export function PlanPicker({ plans, current, extras }: { plans: PlanOption[]; current: string | null; extras: string[] }) {
  const [planKey, setPlanKey] = useState(current ?? "");
  const [picked, setPicked] = useState<string[]>(extras);
  const plan = plans.find((p) => p.key === planKey) ?? null;
  const inPlan = new Set(plan?.features ?? []);
  const extraCount = picked.filter((k) => !inPlan.has(k)).length;

  return (
    <>
      <Select label="Plano" name="plan_key" value={planKey} onChange={(e) => setPlanKey(e.target.value)}>
        <option value="">Sem plano (tudo liberado)</option>
        {plans.map((p) => (
          <option key={p.key} value={p.key}>
            {p.name} · {formatPrice(p.price_month_cents)}/mês{p.active ? "" : " (fora de venda)"}
          </option>
        ))}
      </Select>

      <div className="rounded-xl border border-stone-200 p-3 text-sm dark:border-stone-800">
        <p className="font-medium">
          Recursos deste salão{extraCount ? ` · ${extraCount} extra${extraCount > 1 ? "s" : ""} negociado${extraCount > 1 ? "s" : ""}` : ""}
        </p>
        <p className="mb-2 text-xs text-stone-500">
          {plan
            ? `Os marcados em cinza já vêm no ${plan.name}. Marque outros para liberar só para este salão, sem mudar o plano dos outros.`
            : "Sem plano, o salão usa tudo. Escolha um plano para liberar extras à parte."}
        </p>
        {plan &&
          FEATURE_GROUPS.map((g) => (
            <div key={g} className="mt-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">{g}</p>
              <div className="mt-1 grid gap-1 sm:grid-cols-2">
                {FEATURES.filter((f) => f.group === g).map((f) =>
                  inPlan.has(f.key) ? (
                    <label key={f.key} className="flex items-center gap-2 text-stone-400">
                      <input type="checkbox" checked disabled /> {f.label} <span className="text-xs">(no plano)</span>
                    </label>
                  ) : (
                    <label key={f.key} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        name="extra_features"
                        value={f.key}
                        checked={picked.includes(f.key)}
                        onChange={(e) =>
                          setPicked((cur) => (e.target.checked ? [...cur, f.key] : cur.filter((k) => k !== f.key)))
                        }
                      />
                      {f.label}
                      {picked.includes(f.key) && <span className="text-xs font-medium text-fuchsia-600">extra</span>}
                    </label>
                  ),
                )}
              </div>
            </div>
          ))}
      </div>
    </>
  );
}
