"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const I = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  agenda:
    "M7 3v3M17 3v3M3.5 9h17M5 5h14a1.5 1.5 0 0 1 1.5 1.5V19A1.5 1.5 0 0 1 19 20.5H5A1.5 1.5 0 0 1 3.5 19V6.5A1.5 1.5 0 0 1 5 5Z",
  clients:
    "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM21 19v-1a4 4 0 0 0-3-3.87M15.5 3.13a3.5 3.5 0 0 1 0 6.75",
  services: "M6 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Zm0 11a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM8 8l12 10M8 16 20 6",
  team: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0",
  box: "M21 8 12 3 3 8v8l9 5 9-5V8ZM3 8l9 5 9-5M12 13v8",
  star: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  clock: "M12 7.5V12l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
  bell: "M6 8a6 6 0 1 1 12 0c0 7 3 8.5 3 8.5H3S6 15 6 8Zm4.3 12a1.94 1.94 0 0 0 3.4 0",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  shield: "M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Zm-3 9 2 2 4-4",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-11.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01",
  zap: "M13 2 4 14h7l-1 8 9-12h-7l1-8Z",
  coins: "M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3Zm-8 3v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6",
  wallet: "M3.5 7.5A2.5 2.5 0 0 1 6 5h12.5v3M3.5 7.5V18A1.5 1.5 0 0 0 5 19.5h15a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H6a2.5 2.5 0 0 1-2.5-.5ZM16.5 14h.01",
  stock: "M3 7h18M5 7v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7M9 11h6M4 4h16v3H4z",
  settings: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4",
};

export const NAV = [
  { href: "/painel", label: "Início", icon: I.home },
  { href: "/painel/agenda", label: "Agenda", icon: I.agenda },
  { href: "/painel/clientes", label: "Clientes", icon: I.clients },
  { href: "/painel/ausencias", label: "Ausências", icon: I.clock, proOnly: true, desktopOnly: true },
  { href: "/painel/expediente", label: "Expediente do dia", icon: I.clock, proOnly: true, desktopOnly: true },
  // Relatórios: tela única; na barra do celular só para quem atende e não é dono
  { href: "/painel/relatorios", label: "Relatórios", icon: I.chart, mobileForPro: true },
  { href: "/painel/servicos", label: "Serviços", icon: I.services, perm: "precos" },
  { href: "/painel/profissionais", label: "Equipe", icon: I.team, ownerOnly: true },
  { href: "/painel/pacotes", label: "Pacotes", icon: I.box, desktopOnly: true, perm: "pacotes" },
  { href: "/painel/comissoes", label: "Comissões", icon: I.coins, desktopOnly: true, perm: "faturamento" },
  { href: "/painel/estoque", label: "Estoque", icon: I.stock, desktopOnly: true, perm: "estoque" },
  { href: "/painel/avaliacoes", label: "Avaliações", icon: I.star, desktopOnly: true, ownerOnly: true },
  { href: "/painel/automacoes", label: "Automações", icon: I.zap, desktopOnly: true, ownerOnly: true },
  { href: "/painel/configuracoes", label: "Ajustes", icon: I.settings, ownerOnly: true, mobileMore: true },
  { href: "/painel/auditoria", label: "Auditoria", icon: I.clock, desktopOnly: true, ownerOnly: true },
  { href: "/painel/avisos", label: "Avisos", icon: I.bell, desktopOnly: true },
  { href: "/suporte", label: "Suporte", icon: I.help, desktopOnly: true },
  { href: "/admin", label: "Admin", icon: I.shield, desktopOnly: true, adminOnly: true },
];

export type NavAccess = {
  owner: boolean;
  perms: string[];
  admin?: boolean;
  /** Tem cadastro de profissional (vê os próprios ganhos em Relatórios). */
  pro?: boolean;
  /** Números em destaque ao lado do item (ex.: produtos acabando). */
  badges?: Record<string, number>;
  /** Telas fora do plano do salão: o dono vê com cadeado, a equipe não vê. */
  locked?: string[];
  /** Acesso restrito pelo administrador: só estes itens aparecem. */
  only?: string[];
};

const isLocked = (access: NavAccess, href: string) => !!access.locked?.includes(href);

function Lock() {
  return (
    <span className="ml-auto text-xs opacity-70" title="Não está no seu plano" aria-label="Não está no seu plano">
      🔒
    </span>
  );
}

/** O funcionário vê Início, Agenda, Clientes e o que o dono liberou. */
const visible = ({ owner, perms, admin, pro, locked, only }: NavAccess) =>
  NAV.filter((n) =>
    only && !only.includes(n.href)
      ? false
      : !owner && locked?.includes(n.href)
      ? false
      : "adminOnly" in n
      ? !!admin
      : "proOnly" in n
        ? !!pro
        : owner || ("perm" in n ? perms.includes(n.perm ?? "") : !("ownerOnly" in n)),
  );

function Count({ n, on }: { n?: number; on?: boolean }) {
  if (!n) return null;
  return (
    <span
      className={`ml-auto min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold leading-5 ${
        on ? "bg-white/25 text-white" : "bg-amber-500 text-white"
      }`}
    >
      {n}
    </span>
  );
}

function useActive() {
  const path = usePathname();
  return (href: string) => (href === "/painel" ? path === "/painel" : path.startsWith(href));
}

function Icon({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

const GROUPS: { title: string; hrefs: string[] }[] = [
  { title: "Dia a dia", hrefs: ["/painel", "/painel/agenda", "/painel/clientes", "/painel/ausencias", "/painel/expediente"] },
  {
    title: "Negócio",
    hrefs: [
      "/painel/relatorios",
      "/painel/comissoes",
      "/painel/servicos",
      "/painel/pacotes",
      "/painel/estoque",
      "/painel/profissionais",
      "/painel/avaliacoes",
      "/painel/automacoes",
    ],
  },
];

/** Menu lateral (computador), em grupos. O que não está num grupo vai para "Conta". */
export function SideNav({ access }: { access: NavAccess }) {
  const active = useActive();
  const items = visible(access);
  const grouped = new Set(GROUPS.flatMap((g) => g.hrefs));
  const groups = [
    ...GROUPS.map((g) => ({ title: g.title, items: items.filter((n) => g.hrefs.includes(n.href)) })),
    { title: "Conta", items: items.filter((n) => !grouped.has(n.href)) },
  ].filter((g) => g.items.length);
  return (
    <nav className="flex flex-col gap-5">
      {groups.map((g) => (
        <div key={g.title} className="flex flex-col gap-0.5">
          <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-stone-400">{g.title}</p>
          {g.items.map((n) => {
            const on = active(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${
                  on
                    ? "bg-gradient-to-r from-fuchsia-600 to-rose-500 text-white shadow-md shadow-fuchsia-500/20"
                    : "text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800/70 dark:hover:text-stone-100"
                }`}
              >
                <span className={on ? "text-white" : "text-stone-400"}>
                  <Icon d={n.icon} />
                </span>
                {n.label}
                {isLocked(access, n.href) ? <Lock /> : <Count n={access.badges?.[n.href]} on={on} />}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** Barra de baixo (celular). O que não cabe vai para o botão "Mais". */
export function BottomNav({ access }: { access: NavAccess }) {
  const active = useActive();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const all = visible(access);
  const inMore = (n: (typeof NAV)[number]) =>
    "desktopOnly" in n ||
    "mobileMore" in n ||
    ("proOnly" in n && access.owner) ||
    ("mobileForPro" in n && (access.owner || !access.pro));
  const items = all.filter((n) => !inMore(n));
  const more = all.filter(inMore);
  const moreBadge = more.reduce((t, n) => t + (access.badges?.[n.href] ?? 0), 0);
  const moreOn = more.some((n) => active(n.href));
  const cols = items.length + (more.length ? 1 : 0);
  const tab = (on: boolean) =>
    `flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${
      on ? "text-stone-900 dark:text-stone-50" : "text-stone-400"
    }`;
  const pill = (on: boolean) =>
    `rounded-full px-3 py-0.5 ${on ? "bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-200" : ""}`;
  return (
    <>
      {open && (
        <button
          type="button"
          aria-label="Fechar menu"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-20 bg-black/30 md:hidden"
        />
      )}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden dark:border-stone-800 dark:bg-stone-950/95">
        {open && (
          <div className="grid grid-cols-3 gap-2 border-b border-stone-200 p-3 dark:border-stone-800">
            {more.map((n) => {
              const on = active(n.href);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  className={`flex flex-col items-center gap-1 rounded-2xl px-2 py-3 text-xs font-semibold ${
                    on
                      ? "bg-gradient-to-br from-fuchsia-600 to-rose-500 text-white"
                      : "bg-stone-100 text-stone-700 dark:bg-stone-900 dark:text-stone-200"
                  }`}
                >
                  <Icon d={n.icon} />
                  <span>
                    {n.label}
                    {isLocked(access, n.href) && " 🔒"}
                  </span>
                  {!!access.badges?.[n.href] && (
                    <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white">
                      {access.badges[n.href]}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        )}
        <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {items.map((n) => {
            const on = active(n.href);
            return (
              <Link key={n.href} href={n.href} className={tab(on)}>
                <span className={`relative ${pill(on)}`}>
                  <Icon d={n.icon} />
                  {!!access.badges?.[n.href] && (
                    <span className="absolute -right-0.5 -top-1 min-w-4 rounded-full bg-amber-500 px-1 text-center text-[10px] font-bold leading-4 text-white">
                      {access.badges[n.href]}
                    </span>
                  )}
                </span>
                <span className="w-full truncate px-0.5 text-center">{n.label}</span>
              </Link>
            );
          })}
          {more.length > 0 && (
            <button type="button" onClick={() => setOpen((o) => !o)} className={tab(open || moreOn)} aria-expanded={open}>
              <span className={`relative ${pill(open || moreOn)}`}>
                <Icon d={I.more} />
                {moreBadge > 0 && <span className="absolute right-1 top-0 h-2 w-2 rounded-full bg-amber-500" />}
              </span>
              Mais
            </button>
          )}
        </div>
      </nav>
    </>
  );
}
