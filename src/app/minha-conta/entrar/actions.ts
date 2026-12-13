"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/client-area";
import { afterLoginStep, cleanPhone, isValidPhone } from "@/lib/phone";
import { homeFor } from "@/lib/landing";

export type ClientAuthState = { error?: string; sentTo?: string };

/** Conta sem WhatsApp passa antes pela tela que pede o número. */
function withPhone(user: { user_metadata?: Record<string, unknown> } | null, next: string) {
  return user ? afterLoginStep(user.user_metadata, next) : next;
}

/** Depois de entrar com código: o cliente cria (ou troca, se esqueceu) a senha. */
export async function afterCodeLogin(rawNext: string) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  // sem destino: cada conta vai para a sua área (login único)
  const next = rawNext || (await homeFor(supabase, data.user));
  // Recuperação de senha: vai direto para "nova senha".
  if (next.startsWith("/minha-conta/criar-senha")) return next;
  if (data.user) {
    // Dono ou profissional do salão já tem senha (a mesma do painel): não pede outra.
    const { count } = await supabase
      .from("salon_members")
      .select("salon_id", { count: "exact", head: true })
      .eq("user_id", data.user.id);
    if (count) return withPhone(data.user, next);
    return `/minha-conta/criar-senha?next=${encodeURIComponent(next)}`;
  }
  return next;
}

function translate(message: string) {
  if (/provider is not enabled|unsupported provider/i.test(message))
    return "O login com Google ainda não foi ativado neste salão. Use o código por e-mail.";
  if (/captcha/i.test(message))
    return "Não conseguimos confirmar que você não é um robô. Espere a verificação terminar (ou recarregue a página) e tente de novo.";
  if (/rate limit|too many|security purposes/i.test(message))
    return "Muitos pedidos de código em pouco tempo. Espere um minuto e tente de novo.";
  if (/invalid login credentials/i.test(message))
    return "E-mail ou senha incorretos. Se é seu primeiro acesso ou esqueceu a senha, entre com o código por e-mail.";
  if (/email not confirmed/i.test(message)) return "Confirme seu e-mail: entre com o código por e-mail.";
  if (/should be different/i.test(message)) return "Essa já é a sua senha atual.";
  if (/password should be|weak/i.test(message)) return "Senha fraca. Use pelo menos 6 letras ou números.";
  if (/expired|invalid/i.test(message)) return "Código inválido ou vencido. Confira ou peça um novo.";
  if (/signups not allowed for otp|user not found/i.test(message))
    return "Não encontramos uma conta com esse e-mail. Confira se digitou certo.";
  if (/signups not allowed/i.test(message)) return "Cadastro de novas contas está desligado no momento.";
  return message;
}

async function origin() {
  const h = await headers();
  return h.get("origin") ?? `https://${h.get("host")}`;
}

export async function googleSignIn(formData: FormData) {
  const next = safeNext(String(formData.get("next") ?? ""), "");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${await origin()}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ""}` },
  });
  if (error || !data.url) {
    redirect(`/entrar?next=${encodeURIComponent(next)}&erro=${encodeURIComponent(translate(error?.message ?? "Não foi possível abrir o Google."))}`);
  }
  redirect(data.url);
}

/**
 * Anti-robô do login (Cloudflare Turnstile): quem confere é o próprio Supabase,
 * quando a proteção está ligada lá (Authentication › Attack Protection).
 */
function captchaOption(formData: FormData): { captchaToken?: string } {
  const token = String(formData.get("cf-turnstile-response") ?? "");
  return token ? { captchaToken: token } : {};
}

export async function sendCode(_: ClientAuthState, formData: FormData): Promise<ClientAuthState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const next = safeNext(String(formData.get("next") ?? ""), "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Digite um e-mail válido." };
  // Primeiro acesso: nome e WhatsApp já vão para a conta nova (o Supabase só grava
  // estes dados quando cria a conta; numa conta que já existe, nada muda).
  const data: Record<string, string> = {};
  const name = String(formData.get("name") ?? "").trim().slice(0, 120);
  if (name) Object.assign(data, { name, full_name: name });
  if (formData.has("phone")) {
    const phone = cleanPhone(formData.get("phone"));
    if (!isValidPhone(phone)) return { error: "Digite seu WhatsApp com DDD, por exemplo (11) 98888-7777." };
    data.phone = phone;
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      ...(Object.keys(data).length ? { data } : {}),
      // "Esqueci minha senha" da gestão não cria conta nova.
      shouldCreateUser: formData.get("recover") !== "1",
      emailRedirectTo: `${await origin()}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ""}`,
      ...captchaOption(formData),
    },
  });
  if (error) return { error: translate(error.message) };
  return { sentTo: email };
}

export async function verifyCode(_: ClientAuthState, formData: FormData): Promise<ClientAuthState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const token = String(formData.get("code") ?? "").replace(/\D/g, "");
  const next = safeNext(String(formData.get("next") ?? ""), "");
  if (token.length < 6) return { sentTo: email, error: "Digite o código que chegou no e-mail." };
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error) return { sentTo: email, error: translate(error.message) };
  redirect(await afterCodeLogin(next));
}

export async function passwordSignIn(_: ClientAuthState, formData: FormData): Promise<ClientAuthState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = safeNext(String(formData.get("next") ?? ""), "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Digite um e-mail válido." };
  if (!password) return { error: "Digite sua senha." };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password, options: captchaOption(formData) });
  if (error) return { error: translate(error.message) };
  redirect(withPhone(data.user, next || (await homeFor(supabase, data.user))));
}

export async function createPassword(_: ClientAuthState, formData: FormData): Promise<ClientAuthState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const next = safeNext(String(formData.get("next") ?? ""), "");
  if (password.length < 6) return { error: "A senha precisa ter pelo menos 6 letras ou números." };
  if (password !== confirm) return { error: "As duas senhas não são iguais." };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/entrar${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  const { error } = await supabase.auth.updateUser({ password, data: { has_password: true } });
  if (error && !/should be different/i.test(error.message)) return { error: translate(error.message) };
  if (error) await supabase.auth.updateUser({ data: { has_password: true } });
  redirect(withPhone(data.user, next || (await homeFor(supabase, data.user))));
}
