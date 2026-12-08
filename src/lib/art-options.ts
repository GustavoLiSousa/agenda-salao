// Opções da arte de horários livres (usadas no servidor e na tela).

/** Modelos de arte: muda o jeito que os horários aparecem. */
export const ART_MODELS = [
  { id: "etiquetas", label: "Etiquetas", hint: "Horários em bolinhas" },
  { id: "lista", label: "Lista", hint: "Faixas de horário em linhas" },
  { id: "grade", label: "Grade", hint: "Quadradinhos grandes" },
  { id: "turnos", label: "Turnos", hint: "Manhã, tarde e noite" },
  { id: "elegante", label: "Elegante", hint: "Centralizado e minimalista" },
] as const;
export type ArtModel = (typeof ART_MODELS)[number]["id"];

/** Cores do degradê que fica por cima da foto de fundo. */
export const ART_COLORS = [
  { id: "rosa", label: "Rosa pôr do sol", stops: ["#1e1033", "#6b1a6e", "#e0405e", "#fb923c"], accent: "#6b1a6e" },
  { id: "noite", label: "Roxo noite", stops: ["#0b1026", "#312e81", "#6d28d9", "#a855f7"], accent: "#4c1d95" },
  { id: "dourado", label: "Preto e dourado", stops: ["#0c0a09", "#292524", "#78350f", "#d4a017"], accent: "#78350f" },
  { id: "verde", label: "Verde água", stops: ["#042f2e", "#065f46", "#0d9488", "#5eead4"], accent: "#065f46" },
  { id: "azul", label: "Azul oceano", stops: ["#0c1a3a", "#1e3a8a", "#2563eb", "#38bdf8"], accent: "#1e3a8a" },
  { id: "nude", label: "Nude rosé", stops: ["#3b2525", "#8a5a54", "#c99a8f", "#f1d6cc"], accent: "#8a5a54" },
] as const;
export type ArtColor = (typeof ART_COLORS)[number]["id"] | "salao";

export type ArtFormat = "feed" | "story";

export function isArtModel(v: string | null | undefined): v is ArtModel {
  return ART_MODELS.some((m) => m.id === v);
}
export function isArtColor(v: string | null | undefined): v is ArtColor {
  return v === "salao" || ART_COLORS.some((c) => c.id === v);
}
