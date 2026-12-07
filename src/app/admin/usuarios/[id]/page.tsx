import { notFound } from "next/navigation";
import { Badge, Button, Card, Field, Notice, PageHeader } from "@/components/ui";
import { fmtDate, fmtDateTime, listRpc } from "@/lib/admin";
import { maskEmail } from "@/lib/mask";
import { ROLES, rolesOf, type AdminUser } from "@/lib/roles";
import { requireAdmin } from "@/lib/session";
import { deleteUser, updateUser } from "./actions";
import { Reveal } from "./reveal";

export const metadata = { title: "Usuário | Administração" };

type Audit = { action: string; admin_email: string | null; details: { campos?: string[] } | null; created_at: string };

const ACTION: Record<string, string> = { ver_dados: "Viu os dados completos", editar: "Ajustou", apagar: "Apagou a conta" };

export default async function AdminUsuario({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; erro?: string }>;
}) {
  const [{ id }, q] = await Promise.all([params, searchParams]);
  const { supabase } = await requireAdmin();
  const [{ data }, audit] = await Promise.all([
    listRpc<AdminUser>(supabase, "admin_users"),
    supabase.rpc("admin_user_audit", { p_user: id }),
  ]);
  const log = (audit.data ?? []) as Audit[];
  const u = (data ?? []).find((x) => x.id === id);
  if (!u) notFound();
  const roles = rolesOf(u);
  const owner = u.memberships.some((m) => m.role === "owner");
  const notReady = !!audit.error && /admin_user_audit|schema cache|does not exist/i.test(audit.error.message);

  return (
    <main className="flex flex-col gap-5">
      <PageHeader
        back={{ href: "/admin/usuarios", label: "Usuários" }}
        title={u.name || "Sem nome"}
        subtitle={`Conta criada em ${fmtDate(u.created_at)} · último acesso ${fmtDateTime(u.last_sign_in_at)}`}
        actions={
          <div className="flex flex-wrap gap-1">
            {roles.map((r) => (
              <Badge key={r} className={ROLES[r].cls}>
                {ROLES[r].label}
              </Badge>
            ))}
          </div>
        }
      />
      {q.ok && <Notice kind="success">Dados ajustados.</Notice>}
      {q.erro && <Notice kind="error">{q.erro}</Notice>}
      {notReady && (
        <Notice kind="error">Rode o arquivo fase9_adm_usuarios_e_relatorio.sql no Supabase para liberar a edição.</Notice>
      )}

      <Card className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-semibold">Dados pessoais</h2>
        <Reveal userId={u.id} maskedEmail={maskEmail(u.email)} maskedPhone="" />
        <ul className="text-xs text-stone-600 dark:text-stone-400">
          {u.memberships.map((m) => (
            <li key={m.slug}>
              {m.role === "owner" ? "Dono do" : "Trabalha no"} <b>{m.salon}</b>
            </li>
          ))}
          {u.client_of.map((c) => (
            <li key={`c-${c.slug}`}>
              Cliente do <b>{c.salon}</b>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="flex flex-col gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">Ajustar</h2>
          <p className="text-sm text-stone-500">Preencha só o que quer mudar. Campo vazio continua como está.</p>
        </div>
        <form action={updateUser} className="grid gap-3 sm:grid-cols-3">
          <input type="hidden" name="user_id" value={u.id} />
          <Field label="Nome" name="name" placeholder={u.name ?? ""} />
          <Field label="Telefone" name="phone" type="tel" placeholder="11 99999-9999" />
          <Field label="E-mail de acesso" name="email" type="email" placeholder={maskEmail(u.email)} />
          <div className="sm:col-span-3">
            <Button>Salvar ajustes</Button>
          </div>
        </form>
        <p className="text-xs text-stone-500">
          Trocar o e-mail muda o login da pessoa. Avise antes. Os dados que o salão guarda do cliente (nome e telefone na ficha) são do
          salão e mudam na tela de Clientes dele.
        </p>
      </Card>

      <Card className="flex flex-col gap-3 border-red-200 dark:border-red-900">
        <div>
          <h2 className="font-display text-lg font-semibold text-red-700 dark:text-red-300">Apagar a conta</h2>
          <p className="text-sm text-stone-500">
            Use quando a pessoa pedir a exclusão (LGPD) ou for uma conta de teste. Apaga o login, as notificações e os favoritos. As
            fichas nos salões continuam com o salão, só sem a conta ligada. Não dá para desfazer.
          </p>
        </div>
        {owner ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Esta conta é dona de um salão. Passe o salão para outro dono antes de apagar.
          </p>
        ) : u.is_admin ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">Esta conta é administradora da plataforma e não pode ser apagada aqui.</p>
        ) : (
          <form action={deleteUser} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="user_id" value={u.id} />
            <div className="w-56">
              <Field label='Digite APAGAR para confirmar' name="confirm" autoComplete="off" required />
            </div>
            <button className="rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700">Apagar conta</button>
          </form>
        )}
      </Card>

      <Card className="flex flex-col gap-2">
        <h2 className="font-display text-lg font-semibold">Histórico do ADM nesta conta</h2>
        {log.length === 0 ? (
          <p className="text-sm text-stone-500">Ninguém viu ou ajustou os dados desta conta ainda.</p>
        ) : (
          <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {log.map((a, i) => (
              <li key={i} className="py-1.5">
                {ACTION[a.action] ?? a.action}
                {a.details?.campos?.length ? `: ${a.details.campos.join(", ")}` : ""}
                <span className="text-stone-500"> · {a.admin_email ?? "ADM"} · {fmtDateTime(a.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </main>
  );
}
