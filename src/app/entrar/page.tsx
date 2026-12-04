import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { safeNext } from "@/lib/client-area";
import { ClientLogin } from "@/app/minha-conta/entrar/client-login";
import { BrandMark } from "@/components/brand-mark";
import { getSalonBrand } from "@/lib/brand";
import { homeFor } from "@/lib/landing";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrar | Agenda Inteligente" };
export const viewport = { themeColor: "#0b0618" };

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

  return (
    <main className="relative isolate flex min-h-screen flex-col overflow-hidden bg-[#0b0618] text-stone-100">
      {/* aurora colorida animada ao fundo */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="aurora-a absolute -left-1/4 -top-1/4 h-[70vh] w-[90vw] rounded-full bg-[radial-gradient(closest-side,rgba(192,38,211,0.55),transparent)] blur-3xl" />
        <div className="aurora-b absolute -right-1/4 top-1/4 h-[60vh] w-[80vw] rounded-full bg-[radial-gradient(closest-side,rgba(244,63,94,0.45),transparent)] blur-3xl" />
        <div className="aurora-a absolute -bottom-1/4 left-0 h-[55vh] w-[80vw] rounded-full bg-[radial-gradient(closest-side,rgba(124,58,237,0.5),transparent)] blur-3xl [animation-delay:-6s]" />
        <div className="aurora-b absolute bottom-0 right-0 h-[40vh] w-[50vw] rounded-full bg-[radial-gradient(closest-side,rgba(251,146,60,0.35),transparent)] blur-3xl [animation-delay:-9s]" />
        <div
          className="absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage: "radial-gradient(rgba(255,255,255,.9) 1px, transparent 1px)",
            backgroundSize: "22px 22px",
            maskImage: "radial-gradient(80% 60% at 50% 30%, black, transparent)",
            WebkitMaskImage: "radial-gradient(80% 60% at 50% 30%, black, transparent)",
          }}
        />
      </div>

      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-10">
        <div className="rise-in flex flex-col items-center text-center">
          {salonBrand ? (
            <>
              <span className="relative flex h-24 w-24 items-center justify-center">
                <span className="absolute inset-0 animate-[spin_12s_linear_infinite] rounded-[2rem] bg-[conic-gradient(from_0deg,#c026d3,#f43f5e,#fb923c,#a855f7,#c026d3)] opacity-90 blur-[2px]" />
                <span className="relative flex h-[5.5rem] w-[5.5rem] items-center justify-center rounded-[1.8rem] bg-[#140b26] shadow-[0_18px_60px_-10px_rgba(217,70,239,0.7)]">
                  {salonBrand.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={salonBrand.logo_url} alt={salonBrand.name} className="h-16 w-16 rounded-2xl object-cover" />
                  ) : (
                    <BrandMark className="h-16 w-16" title="Agenda Inteligente" tone="vivid" />
                  )}
                </span>
              </span>
              <p className="mt-7 text-[11px] font-semibold uppercase tracking-[0.34em] text-fuchsia-200/80">{salonBrand.name}</p>
              <h1 className="text-shine mt-2 font-display text-5xl font-semibold tracking-tight">Entrar</h1>
            </>
          ) : (
            <>
              {/* logo oficial da Agenda Inteligente (já traz o nome escrito) */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/agenda-inteligente-logo.webp"
                alt="Agenda Inteligente"
                width={176}
                height={176}
                className="h-44 w-44 drop-shadow-[0_18px_50px_rgba(168,85,247,0.55)]"
              />
              <h1 className="sr-only">Agenda Inteligente</h1>
            </>
          )}
          <p className="mt-4 text-sm leading-relaxed text-violet-100/70">
            Salões, estúdios, barbearias e profissionais da beleza.
            <br />
            Um só login: cliente, profissional ou dono.
          </p>
          <ul className="mt-5 flex flex-wrap justify-center gap-2 text-xs font-medium">
            {[
              ["📅", "Agenda 24h"],
              ["💬", "Lembretes"],
              ["⭐", "Avaliações"],
            ].map(([i, t]) => (
              <li
                key={t}
                className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-violet-50/90 backdrop-blur"
              >
                <span aria-hidden>{i}</span>
                {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="rise-in mt-4 rounded-3xl border border-white/15 bg-white/[0.06] p-5 shadow-2xl shadow-fuchsia-950/50 ring-1 ring-inset ring-white/5 backdrop-blur-2xl [animation-delay:220ms]">
          {!isSupabaseConfigured() && (
            <Banner kind="error">O banco de dados ainda não foi configurado (veja o README).</Banner>
          )}
          {confirmado && !erro && (
            <Banner kind="success">E-mail confirmado! Agora é só entrar com seu e-mail e senha.</Banner>
          )}
          {erro && (
            <Banner kind="error">
              {erro === "1" || erro === "confirmacao"
                ? "Não foi possível entrar pelo link. Tente de novo ou peça um novo código."
                : erro === "link-expirado" || erro === "link"
                  ? "Este link do WhatsApp já foi usado ou passou dos 30 minutos. Mande uma nova mensagem para o salão ou entre com seu e-mail."
                  : erro}
            </Banner>
          )}
          <ClientLogin next={next} />
        </div>
        <p className="mt-4 text-center text-xs leading-relaxed text-violet-200/60">
          Dono de salão, estúdio ou profissional? Entre com a mesma tela.
          <br />
          Ainda sem conta: toque em <b>Primeiro acesso</b> e, depois de entrar, cadastre seu espaço.
        </p>

        {salonSlug && (
          <p className="mt-8 text-center text-sm">
            <Link
              href={`/${salonSlug}`}
              className="text-stone-500 underline-offset-4 hover:text-stone-300 hover:underline"
            >
              ‹ Voltar ao salão
            </Link>
          </p>
        )}
      </div>
    </main>
  );
}

function Banner({ kind, children }: { kind: "error" | "success"; children: React.ReactNode }) {
  return (
    <p
      className={`mb-4 rounded-xl border px-3.5 py-2.5 text-sm ${
        kind === "error"
          ? "border-red-400/30 bg-red-500/10 text-red-200"
          : "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
      }`}
    >
      {children}
    </p>
  );
}
