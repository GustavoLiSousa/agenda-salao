/** Esconde parte de dados pessoais nas telas do ADM (LGPD: mostrar só o necessário). */

export function maskEmail(email: string | null | undefined) {
  if (!email) return "";
  const [user, domain] = email.split("@");
  if (!domain) return "•••";
  return `${user.slice(0, 2)}${"•".repeat(Math.max(3, Math.min(6, user.length - 2)))}@${domain}`;
}

export function maskPhone(phone: string | null | undefined) {
  const d = String(phone ?? "").replace(/\D/g, "");
  if (!d) return "";
  return `•••• ${d.slice(-4)}`;
}
