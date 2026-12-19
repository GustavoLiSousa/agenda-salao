"use client";

import { useActionState, useState } from "react";
import { registerPayment, removePayment, skipPayment, type PaymentState } from "./actions";
import { FREE_REASONS, PAY_METHODS, type Payment, type PayMethod } from "@/lib/caixa";

const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const toInput = (c: number) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
/** "35", "35,5", "1.234,50" → centavos (vazio ou inválido = 0) */
function cents(v: string) {
  let raw = v.trim().replace(/[R$\s]/g, "");
  if (!raw) return 0;
  if (raw.includes(",")) raw = raw.replace(/\./g, "").replace(",", ".");
  const n = Math.round(Number(raw) * 100);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function MethodPicker({
  name,
  value,
  onChange,
  exclude,
}: {
  name: string;
  value: PayMethod | "";
  onChange: (m: PayMethod) => void;
  exclude?: PayMethod | "";
}) {
  return (
    <div className="grid grid-cols-4 gap-1.5">
      <input type="hidden" name={name} value={value} />
      {PAY_METHODS.filter((m) => m.key !== exclude).map((m) => (
        <button
          key={m.key}
          type="button"
          onClick={() => onChange(m.key)}
          aria-pressed={value === m.key}
          className={`flex flex-col items-center gap-0.5 rounded-xl border px-1 py-2 text-xs font-semibold transition ${
            value === m.key
              ? "border-emerald-500 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-200"
              : "border-stone-200 bg-white text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300"
          }`}
        >
          <span aria-hidden className="text-base leading-none">
            {m.icon}
          </span>
          {m.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
        on
          ? "border-stone-900 bg-stone-900 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900"
          : "border-stone-300 text-stone-700 dark:border-stone-700 dark:text-stone-300"
      }`}
    >
      {children}
    </button>
  );
}

const field =
  "w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950";

/**
 * Janelinha da baixa do pagamento: abre ao tocar em Atendido (ou em "Sem baixa"/"Pago").
 * O valor dos serviços fica travado; desconto, forma de pagamento e caixinha à parte.
 */
export function BaixaForm({
  id,
  returnTo,
  title,
  lines,
  servicesCents,
  existing,
  byPackage,
  canFix,
  payoutDone,
  confirmed,
}: {
  id: string;
  returnTo: string;
  title: string;
  lines: { name: string; cents: number }[];
  servicesCents: number;
  existing: Payment | null;
  /** sessão de pacote: já foi paga na venda do pacote */
  byPackage: boolean;
  /** pode salvar (dar baixa nova ou corrigir esta) */
  canFix: boolean;
  /** a comissão do período deste atendimento já foi paga ao profissional */
  payoutDone: boolean;
  /** ainda não foi marcado como atendido */
  confirmed: boolean;
}) {
  const [state, action, pending] = useActionState<PaymentState, FormData>(registerPayment, {});
  const e = existing;
  const [free, setFree] = useState<string>(e ? (e.free_reason ?? "") : byPackage ? "pacote" : "");
  const [hasDiscount, setHasDiscount] = useState(!!e?.discount_cents);
  const [mode, setMode] = useState<"rs" | "pct">(e?.discount_pct ? "pct" : "rs");
  const [discRs, setDiscRs] = useState(e && !e.discount_pct ? toInput(e.discount_cents) : "");
  const [discPct, setDiscPct] = useState(e?.discount_pct ? String(e.discount_pct).replace(".", ",") : "");
  const [method1, setMethod1] = useState<PayMethod | "">(e?.method1 ?? "");
  const [split, setSplit] = useState(!!e?.method2);
  const [method2, setMethod2] = useState<PayMethod | "">(e?.method2 ?? "");
  const [amount2, setAmount2] = useState(e?.method2 ? toInput(e.amount2_cents) : "");
  const [hasTip, setHasTip] = useState(!!e?.tip_cents);
  const [tip, setTip] = useState(e ? toInput(e.tip_cents) : "");
  const [tipMethod, setTipMethod] = useState<PayMethod | "">(e?.tip_method ?? "");
  const [payoutOk, setPayoutOk] = useState(false);
  const [editing, setEditing] = useState(!e);

  const pctNum = Number(discPct.replace(",", ".")) || 0;
  const discount = free || !hasDiscount ? 0 : mode === "pct" ? Math.round((servicesCents * Math.min(100, pctNum)) / 100) : cents(discRs);
  const total = free ? 0 : Math.max(0, servicesCents - discount);
  const a2 = split && method2 ? Math.min(cents(amount2), total) : 0;
  const a1 = total - a2;
  const tipCents = hasTip ? cents(tip) : 0;

  const problem = free
    ? ""
    : discount > servicesCents
      ? "O desconto é maior que o valor dos serviços."
      : total > 0 && !method1
        ? "Escolha a forma de pagamento."
        : split && method2 && (a2 <= 0 || a2 >= total)
          ? "Digite quanto foi na segunda forma (menor que o total)."
          : "";
  const tipProblem = tipCents > 0 && !tipMethod ? "Escolha como veio a caixinha." : "";

  // Resumo da baixa já feita (tocar em "Corrigir" abre o formulário)
  if (e && !editing) {
    return (
      <div className="flex flex-col gap-3">
        <Header title={title} badge="Baixa feita" />
        <dl className="flex flex-col gap-1.5 rounded-2xl bg-stone-50 p-3 text-sm dark:bg-stone-950/60">
          {lines.map((l) => (
            <Row key={l.name} k={l.name} v={brl(l.cents)} muted />
          ))}
          {e.discount_cents > 0 && (
            <Row
              k={`Desconto${e.discount_pct ? ` (${String(e.discount_pct).replace(".", ",")}%)` : ""}${e.discount_reason ? ` · ${e.discount_reason}` : ""}`}
              v={`− ${brl(e.discount_cents)}`}
            />
          )}
          {e.free_reason ? (
            <Row k={FREE_REASONS.find((r) => r.key === e.free_reason)?.label ?? "Não cobrado"} v="R$ 0,00" strong />
          ) : (
            <>
              {e.method1 && <Row k={label(e.method1)} v={brl(e.amount1_cents)} strong />}
              {e.method2 && <Row k={label(e.method2)} v={brl(e.amount2_cents)} strong />}
            </>
          )}
          {e.tip_cents > 0 && <Row k={`Caixinha (${label(e.tip_method)})`} v={brl(e.tip_cents)} />}
          {e.note && <p className="pt-1 text-xs text-stone-500">Obs.: {e.note}</p>}
        </dl>
        {canFix ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-semibold dark:border-stone-700"
            >
              ✎ Corrigir
            </button>
            <form action={removePayment}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="return_to" value={returnTo} />
              <button className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-medium text-red-600 dark:border-stone-700">
                Desfazer baixa
              </button>
            </form>
          </div>
        ) : (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
            Para corrigir uma baixa de outro dia ou de outra pessoa, peça ao dono do salão (ou a quem tem a permissão
            &quot;Corrigir pagamentos&quot;).
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Header title={title} badge={e ? "Corrigir baixa" : "Dar baixa"} />
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="return_to" value={returnTo} />
        <input type="hidden" name="services_cents" value={servicesCents} />
        <input type="hidden" name="free" value={free} />
        <input type="hidden" name="has_discount" value={hasDiscount ? "1" : ""} />
        <input type="hidden" name="discount_mode" value={mode} />
        <input type="hidden" name="split" value={split ? "1" : ""} />
        <input type="hidden" name="payout_done" value={payoutDone ? "1" : ""} />
        <input type="hidden" name="payout_ok" value={payoutOk ? "1" : ""} />

        {/* Serviços: valor travado */}
        <div className="rounded-2xl bg-stone-50 p-3 dark:bg-stone-950/60">
          <dl className="flex flex-col gap-1 text-sm">
            {lines.map((l) => (
              <Row key={l.name} k={l.name} v={brl(l.cents)} muted />
            ))}
          </dl>
          <div className="mt-2 flex items-center justify-between border-t border-stone-200 pt-2 text-sm dark:border-stone-800">
            <span className="text-stone-500">🔒 Valor dos serviços</span>
            <b className="tabular-nums">{brl(servicesCents)}</b>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Toggle on={hasDiscount && !free} onClick={() => { setFree(""); setHasDiscount((v) => !v); }}>
            % Desconto
          </Toggle>
          <Toggle on={!!free} onClick={() => setFree((f) => (f ? "" : byPackage ? "pacote" : "cortesia"))}>
            Não cobrar
          </Toggle>
          <Toggle on={hasTip} onClick={() => setHasTip((v) => !v)}>
            + Caixinha
          </Toggle>
        </div>

        {free ? (
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-stone-500">Por que não cobrou?</span>
            <select value={free} onChange={(ev) => setFree(ev.target.value)} className={field}>
              {FREE_REASONS.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          hasDiscount && (
            <div className="flex flex-col gap-2 rounded-2xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900 dark:bg-amber-950/30">
              <div className="flex items-center gap-2">
                <div className="grid shrink-0 grid-cols-2 rounded-lg bg-white p-0.5 text-xs dark:bg-stone-900">
                  {(["rs", "pct"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      className={`rounded-md px-3 py-1.5 font-semibold ${mode === m ? "bg-amber-500 text-white" : "text-stone-600 dark:text-stone-300"}`}
                    >
                      {m === "rs" ? "R$" : "%"}
                    </button>
                  ))}
                </div>
                {mode === "rs" ? (
                  <input
                    name="discount_value"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={discRs}
                    onChange={(ev) => setDiscRs(ev.target.value)}
                    className={field}
                    aria-label="Desconto em reais"
                  />
                ) : (
                  <input
                    name="discount_pct"
                    inputMode="decimal"
                    placeholder="10"
                    value={discPct}
                    onChange={(ev) => setDiscPct(ev.target.value)}
                    className={field}
                    aria-label="Desconto em porcentagem"
                  />
                )}
                <span className="shrink-0 text-sm font-semibold tabular-nums text-amber-800 dark:text-amber-300">
                  − {brl(discount)}
                </span>
              </div>
              <input
                name="discount_reason"
                maxLength={120}
                defaultValue={e?.discount_reason ?? ""}
                placeholder="Motivo (opcional). Ex.: cliente fiel"
                className={field}
              />
              <p className="text-[11px] text-amber-900/80 dark:text-amber-200/80">
                A comissão é calculada sobre o valor com desconto.
              </p>
            </div>
          )
        )}

        <div className="flex items-baseline justify-between px-1">
          <span className="text-sm text-stone-500">A receber</span>
          <span className="font-display text-2xl font-semibold tabular-nums">{brl(total)}</span>
        </div>

        {!free && total > 0 && (
          <div className="flex flex-col gap-2">
            <p className="px-1 text-xs font-semibold uppercase tracking-wider text-stone-500">Forma de pagamento</p>
            <MethodPicker name="method1" value={method1} onChange={setMethod1} />
            <label className="flex items-center gap-2 px-1 text-sm">
              <input type="checkbox" checked={split} onChange={(ev) => setSplit(ev.target.checked)} />
              Dividir em duas formas
            </label>
            {split && (
              <div className="flex flex-col gap-2 rounded-2xl border border-stone-200 p-3 dark:border-stone-800">
                <MethodPicker name="method2" value={method2} onChange={setMethod2} exclude={method1} />
                <div className="flex items-center gap-2">
                  <input
                    name="amount2"
                    inputMode="decimal"
                    placeholder="Quanto nesta forma"
                    value={amount2}
                    onChange={(ev) => setAmount2(ev.target.value)}
                    className={field}
                  />
                </div>
                {method1 && method2 && a2 > 0 && a2 < total && (
                  <p className="text-xs text-stone-500">
                    {label(method1)} {brl(a1)} + {label(method2)} {brl(a2)}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {hasTip && (
          <div className="flex flex-col gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
            <p className="text-xs text-emerald-900 dark:text-emerald-200">
              Caixinha: 100% do profissional. Não entra no faturamento do salão nem na comissão.
            </p>
            <input
              name="tip"
              inputMode="decimal"
              placeholder="Valor da caixinha"
              value={tip}
              onChange={(ev) => setTip(ev.target.value)}
              className={field}
            />
            <MethodPicker name="tip_method" value={tipMethod} onChange={setTipMethod} />
          </div>
        )}
        {!hasTip && <input type="hidden" name="tip" value="" />}

        {free === "outro" && (
          <input name="note" maxLength={300} defaultValue={e?.note ?? ""} placeholder="Qual o motivo?" className={field} />
        )}

        {payoutDone && (
          <label className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
            <input type="checkbox" className="mt-0.5" checked={payoutOk} onChange={(ev) => setPayoutOk(ev.target.checked)} />
            A comissão deste período já foi paga ao profissional. Mudar esta baixa pode mudar o valor dele. Quero salvar
            mesmo assim.
          </label>
        )}

        {state.error ? (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
            {state.error}
          </p>
        ) : (
          (problem || tipProblem) && <p className="px-1 text-xs text-stone-500">{problem || tipProblem}</p>
        )}

        {canFix ? (
          <button
            disabled={pending || !!problem || !!tipProblem || (payoutDone && !payoutOk)}
            className="rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm disabled:opacity-50"
          >
            {pending ? "Salvando…" : e ? "Salvar correção" : `✓ Confirmar baixa${total ? ` · ${brl(total)}` : ""}`}
          </button>
        ) : (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
            Você não pode dar baixa neste atendimento.
          </p>
        )}
      </form>

      {!e && canFix && confirmed && (
        <form action={skipPayment}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="return_to" value={returnTo} />
          <button className="w-full rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-600 dark:border-stone-700 dark:text-stone-300">
            Pular · marcar atendido e dar baixa depois
          </button>
        </form>
      )}
      {e && (
        <button type="button" onClick={() => setEditing(false)} className="text-sm text-stone-500">
          Voltar sem mudar
        </button>
      )}
    </div>
  );
}

const label = (m: string | null | undefined) => PAY_METHODS.find((x) => x.key === m)?.label ?? "—";

function Header({ title, badge }: { title: string; badge: string }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">{badge}</p>
      <p className="font-display text-lg font-semibold leading-tight">{title}</p>
    </div>
  );
}

function Row({ k, v, muted, strong }: { k: string; v: string; muted?: boolean; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={`min-w-0 truncate ${muted ? "text-stone-500" : ""}`}>{k}</dt>
      <dd className={`shrink-0 tabular-nums ${strong ? "font-semibold" : ""}`}>{v}</dd>
    </div>
  );
}
