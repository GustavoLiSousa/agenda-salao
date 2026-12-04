import { NextResponse } from "next/server";
import { createClient as createAdmin } from "@supabase/supabase-js";
import { createClient as createSsr } from "@/lib/supabase/server";
import { cleanPhone, isValidPhone } from "@/lib/phone";
import { supabaseEnv } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

type Account = { user_id: string; email: string | null; staff: boolean };

/**
 * Link pessoal enviado pelo atendente do WhatsApp. Vale uma vez, por 30 minutos,
 * e só para o número que recebeu. Abre o assistente do salão já com a conta da
 * cliente; na primeira vez, cria a conta com o nome do WhatsApp.
 * Contas da equipe ou do administrador nunca entram por aqui (vão para o login).
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const origin = new URL(req.url).origin;
  const go = (path: string) => NextResponse.redirect(new URL(path, origin), 303);

  const secret = (process.env.PUSH_SERVER_SECRET ?? "").trim();
  const service = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  const { url, key } = supabaseEnv();
  if (!secret || !url || !key || !/^[a-f0-9]{48}$/.test(token)) return go("/entrar?erro=link");

  const anon = createAdmin(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await anon.rpc("server_wa_consume", { p_secret: secret, p_token: token });
  const row = (Array.isArray(data) ? data[0] : data) as { slug: string; phone: string; name: string | null } | undefined;
  if (!row) return go("/entrar?erro=link-expirado");

  const next = `/${row.slug}/assistente?origem=whatsapp`;
  const login = `/entrar?next=${encodeURIComponent(next)}`;
  const phone = cleanPhone(row.phone);
  if (!service || !isValidPhone(phone)) return go(login);

  const ssr = await createSsr();
  const { data: current } = await ssr.auth.getUser();

  const { data: acc } = await anon.rpc("server_wa_account", { p_secret: secret, p_phone: row.phone });
  let account = (Array.isArray(acc) ? acc[0] : acc) as Account | undefined;
  if (account?.staff) return go(login);
  if (current.user && account && current.user.id === account.user_id) return go(next);

  const admin = createAdmin(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  if (!account) {
    // primeira vez: conta de cliente com o nome e o número do WhatsApp
    const email = `wa${phone}@clientes.agendainteligente.app`;
    const { data: created, error } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { name: row.name ?? "", full_name: row.name ?? "", phone, via: "whatsapp" },
    });
    if (error || !created.user) return go(login);
    account = { user_id: created.user.id, email, staff: false };
  }
  if (!account.email) return go(login);

  // entra na conta sem senha: gera um link de acesso e já confirma aqui no servidor
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: account.email });
  const hash = link?.properties?.hashed_token;
  if (linkError || !hash) return go(login);
  if (current.user) await ssr.auth.signOut();
  const { error: otpError } = await ssr.auth.verifyOtp({ type: "magiclink", token_hash: hash });
  if (otpError) return go(login);
  return go(next);
}
