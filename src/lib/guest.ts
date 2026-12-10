import "server-only";
import { cookies } from "next/headers";
import { cleanPhone, isValidPhone } from "@/lib/phone";

// Quem agenda sem conta (salão com "agendar sem login" ligado) é reconhecido
// pelo WhatsApp. Neste aparelho guardamos nome e número para preencher sozinho
// da próxima vez. Nada disso liga a pessoa a uma conta de login.
const GUEST_COOKIE = "agenda_convidado";

export async function readGuest(): Promise<{ name: string; phone: string } | null> {
  const raw = (await cookies()).get(GUEST_COOKIE)?.value;
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { n?: unknown; p?: unknown };
    const phone = cleanPhone(String(v.p ?? ""));
    const name = String(v.n ?? "").slice(0, 80);
    return isValidPhone(phone) ? { name, phone } : null;
  } catch {
    return null;
  }
}

/** Só em Server Actions/Route Handlers. */
export async function rememberGuest(name: string, phone: string) {
  const p = cleanPhone(phone);
  if (!isValidPhone(p)) return;
  (await cookies()).set(GUEST_COOKIE, JSON.stringify({ n: name.trim().slice(0, 80), p }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

/** Segredo do servidor: as funções de agendar sem login só aceitam o app. */
export function serverSecret() {
  return (process.env.PUSH_SERVER_SECRET ?? "").trim();
}
