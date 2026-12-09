import { Plus_Jakarta_Sans } from "next/font/google";
import { redirect } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { safeNext } from "@/lib/client-area";
import { LoginScreen, type LoginNotice } from "./login-screen";
import { getSalonBrand } from "@/lib/brand";
import { homeFor } from "@/lib/landing";

const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] });

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrar | Agenda Inteligente" };
export const viewport = { themeColor: "#12091c" };

export default async function EntrarPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string; confirmado?: string; aba?: string; next?: string }>;
}) {
  // Login único: o mesmo e-mail e senha para cliente, profissional, dono e administrador.
  // O sistema reconhece o papel da conta e leva cada um para a sua área.
  const { erro, confirmado, next: rawNext } = await searchParams;
  const next = safeNext(rawNext, "");
  const nextUrl = new URL(next || "/", "http://x");
  const fromPath = nextUrl.pathname.split("/")[1] ?? "";
  const salonSlug =
    nextUrl.searchParams.get("salao") ??
    (/^[a-z0-9-]{3,60}$/.test(fromPath) && !["minha-conta", "painel", "admin", "suporte", "planos"].includes(fromPath)
      ? fromPath
      : null);

  // Marca própria: o cliente que veio de um salão Premium vê o logo e o nome do salão
  let salonBrand: { name: string; logo_url: string | null } | null = null;
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (data.user) redirect(next || (await homeFor(supabase, data.user)));
    if (salonSlug && /^[a-z0-9-]{3,60}$/.test(salonSlug)) {
      const { data: s } = await supabase
        .from("salons")
        .select("name, logo_url")
        .eq("slug", salonSlug)
        .maybeSingle<{ name: string; logo_url: string | null }>();
      if (s && (await getSalonBrand(salonSlug))?.hide_platform_brand) salonBrand = { name: s.name, logo_url: s.logo_url };
    }
  }

  let notice: LoginNotice | null = null;
  if (!isSupabaseConfigured()) notice = { kind: "error", text: "O banco de dados ainda não foi configurado (veja o README)." };
  else if (erro)
    notice = {
      kind: "error",
      text:
        erro === "1" || erro === "confirmacao"
          ? "Não foi possível entrar pelo link. Tente de novo ou peça um novo código."
          : erro === "link-expirado" || erro === "link"
            ? "Este link do WhatsApp já foi usado ou passou dos 30 minutos. Mande uma nova mensagem para o salão ou entre com seu e-mail."
            : erro,
    };
  else if (confirmado) notice = { kind: "success", text: "E-mail confirmado! Agora é só entrar com seu e-mail e senha." };

  // WhatsApp de vendas/suporte da plataforma: sem ele, os botões de WhatsApp não aparecem.
  const supportWhatsapp = (process.env.NEXT_PUBLIC_SALES_WHATSAPP ?? "").replace(/\D/g, "") || null;
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "") || null;

  return (
    <main className={jakarta.variable}>
      <LoginScreen
        next={next}
        notice={notice}
        salonBrand={salonBrand}
        backHref={salonSlug ? `/${salonSlug}` : null}
        supportWhatsapp={supportWhatsapp}
        siteUrl={siteUrl}
      />
    </main>
  );
}
