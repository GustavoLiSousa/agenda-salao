import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "@/lib/supabase/env";
import { PHONE_PAGE, accountPhone } from "@/lib/phone";

// Telas da área do cliente que abrem mesmo sem WhatsApp na conta.
const NO_PHONE_OK = /^\/minha-conta\/(whatsapp|entrar|criar-senha)(\/|$)/;

// Renova a sessão de login a cada acesso e protege o /painel e o /admin.
// Na área do cliente, conta sem WhatsApp vai primeiro para a tela que pede o número.
export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const { url, key } = supabaseEnv();
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Endereço próprio do salão (ex.: agendar.seusalao.com.br): a página inicial
  // e o /agendar abrem o salão; o resto (login, área do cliente) segue igual.
  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  if (isCustomDomain(host)) {
    const path = request.nextUrl.pathname;
    if (path === "/" || path === "/agendar") {
      const { data: slug } = await supabase.rpc("salon_slug_by_domain", { p_host: host });
      if (typeof slug === "string" && slug) {
        const url = request.nextUrl.clone();
        url.pathname = `/${slug}${path === "/" ? "" : path}`;
        const rewritten = NextResponse.rewrite(url, { request });
        response.cookies.getAll().forEach((c) => rewritten.cookies.set(c));
        return rewritten;
      }
    }
  }

  // Botões que salvam (Server Actions) não são desviados aqui: a própria ação confere o
  // login e manda para /entrar do jeito que o app entende. Desviar aqui devolvia uma
  // página comum e o app mostrava "An unexpected response was received from the server".
  const isAction = request.method === "POST" && request.headers.has("next-action");
  if (!user && !isAction && /^\/(painel|admin)(\/|$)/.test(request.nextUrl.pathname)) {
    const login = request.nextUrl.clone();
    login.pathname = "/entrar";
    login.search = "";
    return NextResponse.redirect(login);
  }

  const path = request.nextUrl.pathname;
  if (
    user &&
    request.method === "GET" &&
    /^\/minha-conta(\/|$)/.test(path) &&
    !NO_PHONE_OK.test(path) &&
    !accountPhone(user.user_metadata)
  ) {
    const gate = request.nextUrl.clone();
    gate.pathname = PHONE_PAGE;
    gate.search = "";
    gate.searchParams.set("next", path + request.nextUrl.search);
    const redirect = NextResponse.redirect(gate);
    // mantém a sessão renovada nesta resposta
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  return response;
}

/** Endereços do próprio sistema (não são de salão). PLATFORM_HOSTS = lista separada por vírgula. */
function isCustomDomain(host: string) {
  if (!host || host === "localhost" || host.endsWith(".vercel.app") || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return false;
  const platform = (process.env.PLATFORM_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  return !platform.includes(host);
}

export const config = {
  matcher: [
    "/((?!_next/static|api/versao$|_next/image|favicon.ico|manifest.webmanifest|sw\\.js$|.*/app\\.webmanifest$|.*/pwa-icon$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
