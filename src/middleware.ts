import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "@/lib/supabase/env";

// Renova a sessão de login a cada acesso e protege o /painel e o /admin.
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

  if (!user && /^\/(painel|admin)(\/|$)/.test(request.nextUrl.pathname)) {
    const login = request.nextUrl.clone();
    login.pathname = "/entrar";
    login.search = "";
    return NextResponse.redirect(login);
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
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*/app\\.webmanifest$|.*/pwa-icon$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
