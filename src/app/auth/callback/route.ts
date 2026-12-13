import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { afterCodeLogin } from "@/app/minha-conta/entrar/actions";
import { isLocalPath } from "@/lib/client-area";

// Para onde o link do e-mail de confirmação leva.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  // sem destino: o login único leva cada conta para a sua área
  const rawNext = searchParams.get("next") ?? "";
  const next = isLocalPath(rawNext) ? rawNext : "";
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  // O Supabase devolve o erro na URL quando o link é inválido ou já foi usado.
  // Login do cliente (área "Meus agendamentos") volta para a tela do cliente.
  const failure = `${origin}/entrar?erro=1${next ? `&next=${encodeURIComponent(next)}` : ""}`;

  if (searchParams.get("error") || searchParams.get("error_description")) {
    return NextResponse.redirect(failure);
  }

  const supabase = await createClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${await landing(next)}`);
    // O Supabase só manda `code` depois de confirmar o e-mail. Se a troca falhou
    // (ex.: link aberto em outro navegador/app, sem o cookie do cadastro),
    // o e-mail já está confirmado: basta entrar com e-mail e senha.
    return NextResponse.redirect(`${origin}/entrar?confirmado=1`);
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) return NextResponse.redirect(`${origin}${await landing(next)}`);
  }

  return NextResponse.redirect(failure);
}

// Quem entrou pelo link do e-mail e ainda não tem senha vai criar uma; sem destino, vai para a sua área.
async function landing(next: string) {
  return !next || next.startsWith("/minha-conta") ? afterCodeLogin(next) : next;
}
