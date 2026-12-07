import Link from "next/link";
import { Badge, Card, Notice, PageHeader } from "@/components/ui";
import { fmtDate, fmtDateTime, listRpc } from "@/lib/admin";
import { maskEmail, maskPhone } from "@/lib/mask";
import { ROLES, rolesOf, type AdminUser, type Role } from "@/lib/roles";
import { requireAdmin } from "@/lib/session";

export const metadata = { title: "Usuários | Administração" };

const REQ: Record<string, string> = { pending: "aguardando", approved: "aprovado", declined: "recusado", cancelled: "cancelado" };

export default async function AdminUsuarios({ searchParams }: { searchParams: Promise<{ papel?: string; q?: string; apagado?: string }> }) {
  const { papel = "", q = "", apagado } = await searchParams;
  const { supabase } = await requireAdmin();
  const { data, error } = await listRpc<AdminUser>(supabase, "admin_users");
  const all = (data ?? []).map((u) => ({ u, roles: rolesOf(u) }));
  const term = q.trim().toLowerCase();
  const rows = all
    .filter(({ roles }) => !papel || roles.includes(papel as Role))
    .filter(({ u }) => !term || `${u.name ?? ""} ${u.email}`.toLowerCase().includes(term));
  const tally = (r: Role) => all.filter((x) => x.roles.includes(r)).length;

  return (
    <main className="flex flex-col gap-4">
      <PageHeader title="Usuários" subtitle={`${all.length} contas na plataforma. E-mail e telefone aparecem escondidos; abra a conta para ver completo (fica registrado).`} />
      {apagado && <Notice kind="success">Conta apagada.</Notice>}
      {error && <Notice kind="error">Não consegui carregar: {error.message}</Notice>}
      <form className="flex gap-2">
        <input type="hidden" name="papel" value={papel} />
        <input
          name="q"
          defaultValue={q}
          placeholder="Buscar nome ou e-mail"
          className="min-w-0 flex-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
        />
        <button className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-medium text-white dark:bg-stone-100 dark:text-stone-900">
          Buscar
        </button>
      </form>
      <div className="flex flex-wrap gap-2">
        {[["", `Todos (${all.length})`] as const, ...(Object.keys(ROLES) as Role[]).map((r) => [r, `${ROLES[r].label} (${tally(r)})`] as const)].map(
          ([k, label]) => (
            <Link
              key={k}
              href={`/admin/usuarios?papel=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              className={`rounded-full px-3 py-1 text-sm ${
                papel === k ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-200"
              }`}
            >
              {label}
            </Link>
          ),
        )}
      </div>
      <Card className="p-0">
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-sm text-stone-500">Ninguém encontrado.</p>
        ) : (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {rows.map(({ u, roles }) => (
              <li key={u.id} className="flex flex-col gap-1.5 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/usuarios/${u.id}`} className="font-medium hover:underline">
                    {u.name || "Sem nome"}
                  </Link>
                  <span className="min-w-0 break-all text-sm text-stone-500">{maskEmail(u.email)}</span>
                  {roles.map((r) => (
                    <Badge key={r} className={ROLES[r].cls}>
                      {ROLES[r].label}
                    </Badge>
                  ))}
                  {!u.confirmed && <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200">E-mail não confirmado</Badge>}
                </div>
                <ul className="break-words text-xs text-stone-600 dark:text-stone-400">
                  {u.memberships.map((m) => (
                    <li key={m.slug}>
                      {m.role === "owner" ? "Dono do" : "Trabalha no"} <b>{m.salon}</b>
                      {m.role === "professional" && (m.professional ? ` como ${m.professional}` : "")}
                      {m.role === "professional" && ` · ${m.permissions.length ? `${m.permissions.length} permissão(ões) extra` : "permissões padrão"}`}
                    </li>
                  ))}
                  {u.client_of.map((c) => (
                    <li key={`c-${c.slug}`}>
                      Cliente do <b>{c.salon}</b>
                      {c.name ? ` como ${c.name}` : ""} · {maskPhone(c.phone)}
                    </li>
                  ))}
                  {u.favorites
                    .filter((f) => !u.client_of.some((c) => c.slug === f.slug))
                    .map((f) => (
                      <li key={`f-${f.slug}`}>
                        Salvou o <b>{f.salon}</b>
                      </li>
                    ))}
                  {u.requests
                    .filter((r) => r.status === "pending" || r.status === "declined")
                    .map((r, i) => (
                      <li key={`r-${i}`}>
                        Pediu para entrar no <b>{r.salon}</b> ({REQ[r.status] ?? r.status})
                      </li>
                    ))}
                </ul>
                <p className="flex flex-wrap items-center gap-x-3 text-[11px] text-stone-400">
                  <span>
                    Criada em {fmtDate(u.created_at)} · último acesso {fmtDateTime(u.last_sign_in_at)}
                  </span>
                  <Link href={`/admin/usuarios/${u.id}`} className="font-medium text-brand-700 hover:underline dark:text-brand-300">
                    Ver, ajustar ou apagar ›
                  </Link>
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </main>
  );
}
