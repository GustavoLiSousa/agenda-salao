"use client";

import { useState } from "react";

/** Mostra só um pedaço do dia (os próximos horários) e o dia inteiro ao tocar. */
export function DayExpander({
  preview,
  children,
  more,
}: {
  preview: React.ReactNode;
  children: React.ReactNode;
  more: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {open ? children : preview}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full border-t border-stone-100 py-2.5 text-center text-sm font-medium text-brand-700 dark:border-stone-800 dark:text-brand-300"
      >
        {open ? "Mostrar menos ▴" : `${more} ▾`}
      </button>
    </>
  );
}
