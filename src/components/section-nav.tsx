"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Abas fixas no topo que levam a cada parte da página do salão.
 *
 * A aba marcada segue a rolagem da página. Ao tocar numa aba, ela fica
 * marcada até a rolagem terminar (antes, a marca pulava entre as abas no
 * caminho e, como "Avaliações" fica perto do fim da página, voltava para
 * "Equipe" porque a seção não conseguia subir até o topo).
 */
export function SectionNav({ items }: { items: { id: string; label: string }[] }) {
  const [active, setActive] = useState(items[0]?.id);
  const navRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // enquanto a página rola até a aba tocada, a rolagem não muda a marca
  const lockUntil = useRef(0);
  const ids = items.map((i) => i.id).join(",");

  const navHeight = () => navRef.current?.getBoundingClientRect().height ?? 56;

  const pick = useCallback(() => {
    if (Date.now() < lockUntil.current) return;
    const list = ids.split(",").filter(Boolean);
    const els = list.map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    if (els.length === 0) return;
    // chegou ao fim da página: a última seção é a que está na tela
    const doc = document.documentElement;
    if (window.innerHeight + window.scrollY >= doc.scrollHeight - 4) {
      setActive(els[els.length - 1].id);
      return;
    }
    const line = navHeight() + 24;
    let current = els[0].id;
    for (const el of els) {
      if (el.getBoundingClientRect().top <= line) current = el.id;
    }
    setActive(current);
  }, [ids]);

  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(pick);
    };
    pick();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [pick]);

  // a aba marcada fica sempre visível na faixa de abas (que rola para o lado)
  useEffect(() => {
    const list = listRef.current;
    const tab = list?.querySelector<HTMLElement>(`[data-id="${active}"]`);
    if (!list || !tab) return;
    const left = tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2;
    list.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
  }, [active]);

  const go = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    setActive(id);
    lockUntil.current = Date.now() + 900;
    const top = el.getBoundingClientRect().top + window.scrollY - navHeight() - 8;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    history.replaceState(null, "", `#${id}`);
  };

  return (
    <nav
      ref={navRef}
      className="sticky top-0 z-20 mt-6 border-b border-stone-200/80 bg-[#f7f5f2]/95 pt-[env(safe-area-inset-top)] backdrop-blur dark:border-stone-800 dark:bg-stone-950/95"
    >
      <ul ref={listRef} className="mx-auto flex max-w-2xl gap-1 overflow-x-auto px-3 [scrollbar-width:none]">
        {items.map((i) => (
          <li key={i.id} className="shrink-0">
            <a
              href={`#${i.id}`}
              data-id={i.id}
              onClick={(e) => go(e, i.id)}
              aria-current={active === i.id ? "true" : undefined}
              className={`block border-b-2 px-3 py-3 text-sm font-medium transition ${
                active === i.id
                  ? "border-stone-900 text-stone-900 dark:border-stone-100 dark:text-stone-100"
                  : "border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-200"
              }`}
            >
              {i.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
