// Carteira de preferências do cliente: o que faz ele se sentir em casa.
import { inputClass } from "@/components/ui";

export type ClientPrefs = {
  pref_drink: string | null;
  pref_talk: string | null;
  pref_ac: string | null;
  allergies: string | null;
  sensitivities: string | null;
};

export const PREFS_COLUMNS = "pref_drink, pref_talk, pref_ac, allergies, sensitivities";

export const DRINK: Record<string, string> = {
  cafe: "☕ Café",
  cha: "🍵 Chá",
  agua: "💧 Água",
  refrigerante: "🥤 Refrigerante",
  nada: "Não quer bebida",
};
export const TALK: Record<string, string> = {
  conversa: "💬 Gosta de conversar",
  silencio: "🤫 Prefere silêncio",
  tanto_faz: "Conversa: tanto faz",
};
export const AC: Record<string, string> = {
  forte: "❄️ Ar forte",
  fraco: "🌤️ Ar fraco",
  desligado: "Ar desligado",
};

export function hasPrefs(p: Partial<ClientPrefs> | null | undefined) {
  return !!p && !!(p.pref_drink || p.pref_talk || p.pref_ac || p.allergies || p.sensitivities);
}

/** Etiquetas curtas para a agenda do profissional. Alergia e sensibilidade em destaque. */
export function PrefsBadges({ p, compact = false }: { p: Partial<ClientPrefs> | null | undefined; compact?: boolean }) {
  if (!p || !hasPrefs(p)) return null;
  const soft = "rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-700 dark:bg-stone-800 dark:text-stone-300";
  const warn = "rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-red-800 dark:bg-red-950 dark:text-red-200";
  return (
    <span className="flex flex-wrap gap-1">
      {p.allergies && <span className={warn}>⚠️ Alergia{compact ? "" : `: ${p.allergies}`}</span>}
      {p.sensitivities && <span className={warn}>Sensível{compact ? "" : `: ${p.sensitivities}`}</span>}
      {p.pref_drink && DRINK[p.pref_drink] && <span className={soft}>{DRINK[p.pref_drink]}</span>}
      {p.pref_talk && TALK[p.pref_talk] && <span className={soft}>{TALK[p.pref_talk]}</span>}
      {p.pref_ac && AC[p.pref_ac] && <span className={soft}>{AC[p.pref_ac]}</span>}
    </span>
  );
}

function Choice({ name, label, options, value }: { name: string; label: string; options: Record<string, string>; value: string | null }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium text-stone-700 dark:text-stone-300">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {[["", "Não informado"], ...Object.entries(options)].map(([k, l]) => (
          <label
            key={k}
            className="cursor-pointer rounded-full border border-stone-300 px-3 py-1.5 text-sm has-[:checked]:border-stone-900 has-[:checked]:bg-stone-900 has-[:checked]:text-white dark:border-stone-700 dark:has-[:checked]:border-stone-100 dark:has-[:checked]:bg-stone-100 dark:has-[:checked]:text-stone-900"
          >
            <input type="radio" name={name} value={k} defaultChecked={(value ?? "") === k} className="sr-only" />
            {l}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Campos do formulário (usado pelo salão e pelo próprio cliente). */
export function PrefsFields({ p }: { p: Partial<ClientPrefs> | null | undefined }) {
  return (
    <div className="flex flex-col gap-4">
      <Choice name="pref_drink" label="Bebida" options={DRINK} value={p?.pref_drink ?? null} />
      <Choice name="pref_talk" label="Durante o atendimento" options={TALK} value={p?.pref_talk ?? null} />
      <Choice name="pref_ac" label="Ar-condicionado" options={AC} value={p?.pref_ac ?? null} />
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-stone-700 dark:text-stone-300">Alergias</span>
        <input name="allergies" maxLength={300} defaultValue={p?.allergies ?? ""} placeholder="Ex.: amônia, esmalte com formol, látex" className={inputClass} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-stone-700 dark:text-stone-300">Sensibilidade</span>
        <input name="sensitivities" maxLength={300} defaultValue={p?.sensitivities ?? ""} placeholder="Ex.: couro cabeludo sensível, unha fina" className={inputClass} />
      </label>
    </div>
  );
}

/** Lê os campos do formulário, só aceitando valores conhecidos. */
export function prefsFromForm(formData: FormData): ClientPrefs {
  const pick = (name: string, options: Record<string, string>) => {
    const v = String(formData.get(name) ?? "");
    return v in options ? v : null;
  };
  const text = (name: string) => String(formData.get(name) ?? "").trim().slice(0, 300) || null;
  return {
    pref_drink: pick("pref_drink", DRINK),
    pref_talk: pick("pref_talk", TALK),
    pref_ac: pick("pref_ac", AC),
    allergies: text("allergies"),
    sensitivities: text("sensitivities"),
  };
}
