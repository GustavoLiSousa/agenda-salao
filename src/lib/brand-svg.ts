// Logo da Agenda Inteligente em texto SVG (para ícones gerados no servidor,
// como o atalho do salão sem logo). Mesmo desenho de components/brand-mark.tsx.
export function brandSvg(tone: "gold" | "vivid" = "vivid") {
  const c = tone === "vivid" ? ["#fef3c7", "#fb7185", "#a855f7", "#f0abfc"] : ["#f6e9c9", "#d6b57d", "#97703d", "#d6b57d"];
  const ticks = Array.from({ length: 12 }, (_, i) =>
    i === 0
      ? ""
      : `<line x1="32" y1="5.2" x2="32" y2="${i % 3 === 0 ? 8.6 : 7}" stroke="url(#g)" stroke-width="${i % 3 === 0 ? 1.3 : 0.8}" stroke-linecap="round" transform="rotate(${i * 30} 32 32)" opacity="0.85"/>`,
  ).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="12" y1="6" x2="52" y2="58" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${c[0]}"/><stop offset="0.45" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient><radialGradient id="s" cx="32" cy="30" r="30" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${c[3]}" stop-opacity="0.18"/><stop offset="1" stop-color="${c[3]}" stop-opacity="0"/></radialGradient></defs><circle cx="32" cy="32" r="29" fill="url(#s)"/><circle cx="32" cy="32" r="29" fill="none" stroke="url(#g)" stroke-width="0.9" opacity="0.75"/>${ticks}<g fill="url(#g)"><path d="M32 9.5 L20.4 39.2 L23.4 40.2 Z"/><path d="M32 9.5 L43.6 39.2 L40.6 40.2 Z"/></g><path d="M25.6 28.2 H38.4" stroke="url(#g)" stroke-width="1.4" stroke-linecap="round"/><circle cx="32" cy="28.2" r="2" fill="#0c0a09" stroke="url(#g)" stroke-width="1.2"/><g fill="none" stroke="url(#g)" stroke-width="1.8"><ellipse cx="20.2" cy="46" rx="5" ry="4.4" transform="rotate(-18 20.2 46)"/><ellipse cx="43.8" cy="46" rx="5" ry="4.4" transform="rotate(18 43.8 46)"/></g><circle cx="32" cy="9.6" r="1.1" fill="#fff7e2"/></svg>`;
}

export const brandSvgDataUrl = (tone: "gold" | "vivid" = "vivid") =>
  `data:image/svg+xml;base64,${Buffer.from(brandSvg(tone)).toString("base64")}`;
