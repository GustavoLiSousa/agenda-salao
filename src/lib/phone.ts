// WhatsApp do cliente: guardamos só os números, com DDD e sem o 55 do Brasil.
// Fica sem dependências do Next para poder ser usado também no middleware.

/** "+55 (11) 98888-7777" -> "11988887777" */
export function cleanPhone(raw: unknown) {
  return String(raw ?? "")
    .replace(/\D/g, "")
    .replace(/^0+/, "")
    .replace(/^55(?=\d{10,11}$)/, "");
}

/** DDD (11 a 99) + 8 ou 9 números. */
export function isValidPhone(phone: string) {
  return /^[1-9]{2}\d{8,9}$/.test(phone);
}

/** O WhatsApp salvo na conta (user_metadata.phone), ou null se faltar ou estiver errado. */
export function accountPhone(metadata: Record<string, unknown> | null | undefined) {
  const phone = cleanPhone(metadata?.phone);
  return isValidPhone(phone) ? phone : null;
}

/** Tela que pede o WhatsApp antes de seguir para `next`. */
export const PHONE_PAGE = "/minha-conta/whatsapp";
export function phoneGate(next: string) {
  return `${PHONE_PAGE}?next=${encodeURIComponent(next)}`;
}

/**
 * Para onde mandar o cliente depois de entrar: se a conta ainda não tem
 * WhatsApp, passa antes pela tela do número. Quem vai para a gestão
 * (/painel, /admin) não é parado aqui.
 */
export function afterLoginStep(metadata: Record<string, unknown> | null | undefined, next: string) {
  if (/^\/(painel|admin)(\/|$|\?)/.test(next)) return next;
  return accountPhone(metadata) ? next : phoneGate(next);
}
