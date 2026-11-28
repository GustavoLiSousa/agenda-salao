/** Os quatro papéis da plataforma e como descobrir o papel de cada conta. */

export type AdminUser = {
  id: string;
  email: string;
  name: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  confirmed: boolean;
  is_admin: boolean;
  memberships: { salon: string; slug: string; role: "owner" | "professional"; permissions: string[]; professional: string | null }[];
  client_of: { salon: string; slug: string; name: string | null; phone: string }[];
  favorites: { salon: string; slug: string }[];
  requests: { salon: string; status: string; created_at: string }[];
};

export const ROLES = {
  admin: { label: "Administrador", cls: "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-950 dark:text-fuchsia-200" },
  owner: { label: "Proprietário", cls: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200" },
  professional: { label: "Profissional", cls: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200" },
  client: { label: "Cliente", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
} as const;

export type Role = keyof typeof ROLES;

/**
 * Papéis de uma conta. Uma conta pode ter mais de um (ex.: dono de um salão e cliente de outro).
 * Conta sem salão e sem pedido de entrada é cliente.
 */
export function rolesOf(u: Pick<AdminUser, "is_admin" | "memberships" | "client_of" | "favorites" | "requests">): Role[] {
  const r: Role[] = [];
  if (u.is_admin) r.push("admin");
  if (u.memberships.some((m) => m.role === "owner")) r.push("owner");
  if (u.memberships.some((m) => m.role === "professional")) r.push("professional");
  const pendingStaff = u.requests.some((q) => q.status === "pending");
  if (u.client_of.length || u.favorites.length || (!r.length && !pendingStaff)) r.push("client");
  return r;
}
