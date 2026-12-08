// Ícones de linha das comodidades e formas de pagamento (mesmo traço dos atalhos do salão).

const P: Record<string, string[]> = {
  wifi: ["M2.5 9a14 14 0 0 1 19 0", "M5.5 12.5a9.5 9.5 0 0 1 13 0", "M8.5 16a5 5 0 0 1 7 0", "M12 19.5h.01"],
  acessivel: [
    "M10 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z",
    "M10 7.5v6h5l2.5 5.5",
    "M10 10.5h4.5",
    "M7 10.8a5 5 0 1 0 6.9 6.7",
  ],
  criancas: [
    "M12 21a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15Z",
    "M9.5 15.5a3.5 3.5 0 0 0 5 0",
    "M9.5 12h.01M14.5 12h.01",
    "M12 6c0-1.7 1.1-2.8 2.6-2.8",
  ],
  ar: ["M12 3v18", "M4.2 7.5l15.6 9", "M4.2 16.5l15.6-9", "M9.5 4.5 12 7l2.5-2.5", "M9.5 19.5 12 17l2.5 2.5"],
  cafe: [
    "M4 9h12v4.5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z",
    "M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16",
    "M8 3.5c-.8 1 .8 2 0 3M12 3.5c-.8 1 .8 2 0 3",
    "M3 21h14",
  ],
  pets: [
    "M12 20.5c-2.5 0-4.5-1.3-4.5-3.3 0-2 2-4.2 4.5-4.2s4.5 2.2 4.5 4.2c0 2-2 3.3-4.5 3.3Z",
    "M6 12.1a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2Z",
    "M9.5 8.1a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2Z",
    "M14.5 8.1a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2Z",
    "M18 12.1a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2Z",
  ],
  parking: [
    "M5 3.5h14A1.5 1.5 0 0 1 20.5 5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5Z",
    "M9.5 17V7H13a3 3 0 0 1 0 6H9.5",
  ],
  sem_parking: [
    "M5 3.5h14A1.5 1.5 0 0 1 20.5 5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5Z",
    "M9.5 17V7H13a3 3 0 0 1 0 6H9.5",
    "M4 4l16 16",
  ],
  pix: ["M12 2.5 21.5 12 12 21.5 2.5 12Z", "M12 8l4 4-4 4-4-4Z"],
  dinheiro: [
    "M3.5 6.5h17v11h-17Z",
    "M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
    "M6.5 9.5h.01M17.5 14.5h.01",
  ],
  cartao: [
    "M5 5.5h14A1.5 1.5 0 0 1 20.5 7v10a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17V7A1.5 1.5 0 0 1 5 5.5Z",
    "M3.5 9.5h17",
    "M7 14.5h3",
  ],
  parcelado: [
    "M5 5.5h14A1.5 1.5 0 0 1 20.5 7v10a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17V7A1.5 1.5 0 0 1 5 5.5Z",
    "M3.5 9.5h17",
    "M7 14.5h1.5M10.5 14.5h1.5M14 14.5h1.5",
  ],
  vale: [
    "M3.5 7.5A1.5 1.5 0 0 1 5 6h14a1.5 1.5 0 0 1 1.5 1.5V10a2 2 0 0 0 0 4v2.5A1.5 1.5 0 0 1 19 18H5a1.5 1.5 0 0 1-1.5-1.5V14a2 2 0 0 0 0-4Z",
    "M14 6v2M14 11v2M14 16v2",
  ],
};

/** Cor do círculo de cada ícone. */
const TONE: Record<string, string> = {
  wifi: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  acessivel: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  criancas: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  ar: "bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300",
  cafe: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300",
  pets: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  parking: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
  sem_parking: "bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400",
  pix: "bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300",
  dinheiro: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  cartao: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  parcelado: "bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300",
  vale: "bg-lime-100 text-lime-800 dark:bg-lime-950 dark:text-lime-300",
};

export function AmenityIcon({ name, size = 22, className = "" }: { name: string; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {(P[name] ?? []).map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/** Ícone dentro de um círculo colorido. */
export function AmenityBadge({ name, size = 44 }: { name: string; size?: number }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full ${TONE[name] ?? TONE.sem_parking}`}
      style={{ width: size, height: size }}
    >
      <AmenityIcon name={name} size={Math.round(size * 0.5)} />
    </span>
  );
}
