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

  if (!user && /^\/(painel|admin)(\/|$)/.test(request.nextUrl.pathname)) {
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

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw\\.js$|.*/app\\.webmanifest$|.*/pwa-icon$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
