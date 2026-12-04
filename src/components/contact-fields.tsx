"use client";

import Link from "next/link";
import { Field } from "@/components/ui";

function prettyPhone(p: string) {
  const d = p.replace(/\D/g, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return p;
}

/**
 * Nome e WhatsApp na confirmação do agendamento.
 * Conta com WhatsApp salvo: o número é sempre o da conta logada (não dá para
 * agendar com o número de outra pessoa); para trocar, o cliente edita o perfil.
 */
export function ContactFields({
  name,
  setName,
  phone,
  setPhone,
  accountPhone,
}: {
  name: string;
  setName: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  accountPhone?: string;
}) {
  return (
    <>
      <Field label="Seu nome" name="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
      {accountPhone ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm dark:border-stone-800 dark:bg-stone-900">
          <input type="hidden" name="phone" value={accountPhone} />
          <span>
            <span className="block text-xs text-stone-500">Seu WhatsApp</span>
            <span className="font-medium tabular-nums">{prettyPhone(accountPhone)}</span>
          </span>
          <Link href="/minha-conta/perfil" className="text-xs text-brand-700 underline-offset-4 hover:underline dark:text-brand-300">
            Trocar no perfil
          </Link>
        </div>
      ) : (
        <Field
          label="Seu WhatsApp"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="11 99999-9999"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          required
        />
      )}
    </>
  );
}
