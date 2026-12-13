"use client";

import { useActionState, useEffect, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ArrowRight,
  Bell,
  Check,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  LifeBuoy,
  Lock,
  Mail,
  MessageCircle,
  Phone,
  Share2,
  Sparkles,
  Star,
  User,
  UserPlus,
  X,
} from "lucide-react";
import {
  googleSignIn,
  passwordSignIn,
  sendCode,
  verifyCode,
  type ClientAuthState,
} from "@/app/minha-conta/entrar/actions";
import { sendAccessHelp, type AccessHelpState } from "./support-actions";
import { Captcha } from "@/components/captcha";

type AuthView = "login" | "first-access" | "forgot-password";

export type LoginNotice = { kind: "error" | "success"; text: string };

// O botão do Google só aparece depois que o provedor Google for ativado no Supabase
// (variável NEXT_PUBLIC_GOOGLE_LOGIN=on na Vercel).
const googleEnabled = process.env.NEXT_PUBLIC_GOOGLE_LOGIN === "on";

const primaryButton =
  "flex h-[50px] w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-white shadow-[0_10px_28px_rgba(219,39,119,0.28)] transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60";
const primaryStyle = { background: "linear-gradient(90deg, #be185d 0%, #db2777 45%, #d97706 100%)" };
const inputClass =
  "h-[48px] w-full rounded-xl border border-white/[0.1] bg-black/25 pl-10 pr-4 text-[15px] text-white transition placeholder:text-white/35 focus:border-amber-300/60 focus:bg-black/35 focus:outline-none";
const labelClass = "mb-1.5 block text-[12px] font-medium text-white/80";

/**
 * Tela única de login (cliente, profissional, dono e administrador).
 * Visual novo (dez/2026) ligado ao fluxo de sempre: senha, código por e-mail
 * para primeiro acesso e para quem esqueceu a senha, e volta para `next`.
 */
export function LoginScreen({
  next,
  notice,
  salonBrand,
  backHref,
  siteUrl,
}: {
  next: string;
  notice: LoginNotice | null;
  salonBrand: { name: string; logo_url: string | null } | null;
  backHref: string | null;
  siteUrl: string | null;
}) {
  const [view, setView] = useState<AuthView>("login");
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [supportOpen, setSupportOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [inviteUrl, setInviteUrl] = useState(siteUrl ?? "");
  // Ao voltar para o login, o fluxo do código recomeça do zero (outro e-mail, novo código).
  const [flowKey, setFlowKey] = useState(0);

  const [signed, signIn, signingIn] = useActionState<ClientAuthState, FormData>(passwordSignIn, {});
  useEffect(() => {
    if (!siteUrl) setInviteUrl(window.location.origin);
  }, [siteUrl]);


  const goTo = (v: AuthView) => {
    setView(v);
    setShowPassword(false);
    setFlowKey((k) => k + 1);
  };

  const handleCopyReferral = async () => {
    const text = `Conheça a Agenda Inteligente, a agenda online para salões e profissionais da beleza: ${inviteUrl}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Agenda Inteligente", text, url: inviteUrl });
        return;
      }
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      /* a pessoa fechou o compartilhar */
    }
  };

  return (
    <div
      className="flex min-h-screen w-full flex-col items-center justify-between text-white antialiased selection:bg-amber-400/30 selection:text-amber-200"
      style={{
        fontFamily: "var(--font-jakarta), var(--font-inter), sans-serif",
        background:
          "radial-gradient(circle at 85% 12%, rgba(168, 85, 247, 0.18), transparent 42%), radial-gradient(circle at 12% 35%, rgba(217, 119, 6, 0.12), transparent 45%), radial-gradient(circle at 50% 90%, rgba(190, 24, 93, 0.16), transparent 50%), linear-gradient(180deg, #12091c 0%, #170c22 50%, #100818 100%)",
      }}
    >
      <div className="flex w-full max-w-[430px] flex-1 flex-col pb-6">
        {salonBrand ? <SalonBanner brand={salonBrand} /> : <PlatformBanner />}

        <div className="-mt-1 flex flex-1 flex-col px-5">
          <div className="mb-4 text-center">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-amber-200/80">
              Gestão Inteligente &amp; Automação de Horários
            </p>
            <h1 className="mt-1 text-[15px] font-medium tracking-tight text-white/95">
              Sua agenda organizada, seus clientes conectados.
            </h1>
          </div>

          <div className="mb-4 grid grid-cols-3 gap-1 rounded-2xl border border-white/[0.08] bg-white/[0.04] px-2 py-2.5 backdrop-blur-md">
            <div className="flex items-center justify-center gap-1.5 text-[11.5px] font-medium text-white/85">
              <Clock className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>Agenda 24h</span>
            </div>
            <div className="flex items-center justify-center gap-1.5 border-x border-white/[0.08] text-[11.5px] font-medium text-white/85">
              <Bell className="h-3.5 w-3.5 shrink-0 text-rose-300" />
              <span>Automação</span>
            </div>
            <div className="flex items-center justify-center gap-1.5 text-[11.5px] font-medium text-white/85">
              <Star className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>Avaliações</span>
            </div>
          </div>

          {/* CARD DE AUTENTICAÇÃO */}
          <div className="relative rounded-[26px] border border-white/[0.09] bg-white/[0.045] p-6 shadow-[0_24px_60px_rgba(0,0,0,0.45)] backdrop-blur-xl">
            <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-amber-200/35 to-transparent" />

            {notice && view === "login" && <Alert kind={notice.kind}>{notice.text}</Alert>}

            {view === "login" && (
              <>
                <div className="mb-5 flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-[20px] font-bold tracking-tight text-white">Acesse sua conta</h2>
                    <p className="mt-0.5 text-[12.5px] text-white/60">Cliente • Profissional • Gestor</p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.06] px-2.5 py-1 text-[10.5px] font-medium text-amber-200/90">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
                    Acesso Unificado
                  </span>
                </div>

                {googleEnabled && (
                  <>
                    <form action={googleSignIn}>
                      <input type="hidden" name="next" value={next} />
                      <button className="flex h-[48px] w-full items-center justify-center gap-3 rounded-xl bg-white font-semibold text-stone-800 shadow-sm transition hover:bg-stone-100 active:scale-[0.99]">
                        <GoogleIcon />
                        Entrar com Google
                      </button>
                    </form>
                    <Divider />
                  </>
                )}

                <form action={signIn} className="space-y-4">
                  <input type="hidden" name="next" value={next} />
                  <Field label="E-mail" icon={<Mail className="h-4 w-4" />}>
                    <input
                      name="email"
                      type="email"
                      required
                      autoComplete="email"
                      inputMode="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="seu@email.com"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Senha" icon={<Lock className="h-4 w-4" />}>
                    <input
                      name="password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      placeholder="••••••••"
                      className={`${inputClass} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-white/45 transition hover:text-white/80"
                      aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </Field>
                  <Captcha resetKey={signed} />
                  {signed.error && <Alert kind="error">{signed.error}</Alert>}
                  <button type="submit" disabled={signingIn} className={`${primaryButton} mt-1`} style={primaryStyle}>
                    <span>{signingIn ? "Entrando..." : "Entrar"}</span>
                    {!signingIn && <ArrowRight className="h-4 w-4" />}
                  </button>
                </form>

                <Divider />

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => goTo("first-access")}
                    className="flex h-[46px] w-full items-center justify-between rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 transition hover:bg-white/[0.08]"
                  >
                    <span className="flex items-center gap-2.5 text-[13.5px] font-semibold text-white">
                      <UserPlus className="h-4 w-4 shrink-0 text-amber-300" />
                      <span>Primeiro acesso</span>
                    </span>
                    <span className="rounded-full border border-amber-300/20 bg-amber-400/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-200/80">
                      Criar conta
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => goTo("forgot-password")}
                    className="flex h-[46px] w-full items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 transition hover:bg-white/[0.07]"
                  >
                    <span className="flex items-center gap-2.5 text-[13.5px] font-medium text-white/85">
                      <KeyRound className="h-4 w-4 shrink-0 text-rose-300" />
                      <span>Esqueci minha senha</span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-white/40" />
                  </button>
                </div>
              </>
            )}

            {view !== "login" && (
              <div>
                <button
                  type="button"
                  onClick={() => goTo("login")}
                  className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-amber-200/85 hover:text-amber-200"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Voltar para o login
                </button>
                <CodeFlow key={flowKey} view={view} next={next} email={email} setEmail={setEmail} />
              </div>
            )}
          </div>

          <div className="mt-5 space-y-2.5 text-center">
            {!salonBrand && (
              <button
                type="button"
                onClick={() => setSupportOpen(true)}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.04] px-4 py-2 text-[12px] font-medium text-amber-200/90 transition hover:bg-white/[0.08]"
              >
                <LifeBuoy className="h-3.5 w-3.5 text-amber-300" />
                <span>Suporte, indicações ou contratar o app</span>
              </button>
            )}
            <p className="text-[11px] text-white/40">Acesso único para clientes, profissionais e gestores</p>
            {backHref && (
              <p className="pt-2 text-sm">
                <a href={backHref} className="text-white/50 underline-offset-4 hover:text-white/80 hover:underline">
                  ‹ Voltar ao salão
                </a>
              </p>
            )}
          </div>
        </div>
      </div>

      {supportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center"
          onClick={() => setSupportOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Central Agenda Inteligente"
            className="w-full max-w-[400px] rounded-[24px] border border-white/15 bg-[#1b0f29] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-white">Central Agenda Inteligente</h3>
              <button
                type="button"
                onClick={() => setSupportOpen(false)}
                className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-4 text-[12.5px] text-white/65">Selecione como podemos ajudar você ou seu negócio hoje:</p>

            <div className="space-y-2.5">
              <AccessHelp key={String(supportOpen)} email={email} />
              <SupportOption
                href="/planos"
                icon={<Sparkles className="h-5 w-5 shrink-0 text-amber-300" />}
                title="Quero contratar o sistema"
                subtitle="Veja os planos para profissionais, estúdios e empresas"
              />
              <button
                type="button"
                onClick={handleCopyReferral}
                className="flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[0.05] p-3.5 text-left transition hover:bg-white/[0.09]"
              >
                {copiedLink ? (
                  <Check className="h-5 w-5 shrink-0 text-emerald-400" />
                ) : (
                  <Share2 className="h-5 w-5 shrink-0 text-purple-300" />
                )}
                <div>
                  <div className="text-[13.5px] font-semibold text-white">
                    {copiedLink ? "Link de indicação copiado!" : "Indicar o Agenda Inteligente"}
                  </div>
                  <div className="text-[11.5px] text-white/55">Compartilhar o link com quem tem salão ou atende clientes</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Primeiro acesso e "esqueci a senha": código por e-mail e, depois, a senha. */
function CodeFlow({
  view,
  next,
  email,
  setEmail,
}: {
  view: "first-access" | "forgot-password";
  next: string;
  email: string;
  setEmail: (v: string) => void;
}) {
  const [firstSent, sendFirst, sendingFirst] = useActionState<ClientAuthState, FormData>(sendCode, {});
  const [forgotSent, sendForgot, sendingForgot] = useActionState<ClientAuthState, FormData>(sendCode, {});
  const [checked, check, checking] = useActionState<ClientAuthState, FormData>(verifyCode, {});
  // Recuperação: depois do código, a pessoa cai direto em "nova senha" e segue para onde ia.
  const recoverNext = `/minha-conta/criar-senha${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  const codeSentTo = view === "first-access" ? firstSent.sentTo : forgotSent.sentTo;

  return (
    <>
    {codeSentTo ? (
      <>
        <h2 className="text-[19px] font-bold text-white">Digite o código</h2>
        <p className="mb-5 mt-0.5 text-[12.5px] text-white/60">
          Enviamos um código para <b className="text-white/85">{codeSentTo}</b>. Digite aqui ou toque no link do
          e-mail. Veja também a caixa de spam.
        </p>
        <form action={check} className="space-y-4">
          <input type="hidden" name="next" value={view === "forgot-password" ? recoverNext : next} />
          <input type="hidden" name="email" value={codeSentTo} />
          <Field label="Código" icon={<KeyRound className="h-4 w-4" />}>
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]*"
              maxLength={12}
              required
              autoFocus
              placeholder="000000"
              className={`${inputClass} tracking-[0.3em]`}
            />
          </Field>
          {checked.error && <Alert kind="error">{checked.error}</Alert>}
          <button type="submit" disabled={checking} className={primaryButton} style={primaryStyle}>
            {checking ? "Entrando..." : view === "forgot-password" ? "Continuar para nova senha" : "Entrar"}
          </button>
        </form>
      </>
    ) : view === "first-access" ? (
      <>
        <h2 className="text-[19px] font-bold text-white">Primeiro acesso</h2>
        <p className="mb-5 mt-0.5 text-[12.5px] text-white/60">
          Ative seu perfil para agendar ou gerenciar seu espaço. Mandamos um código para o seu e-mail e, depois,
          você cria sua senha.
        </p>
        <form action={sendFirst} className="space-y-4">
          <input type="hidden" name="next" value={next} />
          <Field label="Nome completo" icon={<User className="h-4 w-4" />}>
            <input
              name="name"
              required
              autoComplete="name"
              maxLength={120}
              placeholder="Como deseja ser chamado"
              className={inputClass}
            />
          </Field>
          <Field label="E-mail" icon={<Mail className="h-4 w-4" />}>
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="seu@email.com"
              className={inputClass}
            />
          </Field>
          <Field label="WhatsApp" icon={<Phone className="h-4 w-4" />}>
            <input
              name="phone"
              type="tel"
              required
              autoComplete="tel-national"
              inputMode="tel"
              placeholder="(11) 98888-7777"
              className={inputClass}
            />
          </Field>
          <Captcha resetKey={firstSent} />
          {firstSent.error && <Alert kind="error">{firstSent.error}</Alert>}
          <button type="submit" disabled={sendingFirst} className={primaryButton} style={primaryStyle}>
            {sendingFirst ? "Enviando..." : "Receber código por e-mail"}
          </button>
        </form>
      </>
    ) : (
      <>
        <h2 className="text-[19px] font-bold text-white">Recuperar senha</h2>
        <p className="mb-5 mt-0.5 text-[12.5px] text-white/60">
          Informe o e-mail cadastrado. Mandamos um código e você escolhe uma senha nova.
        </p>
        <form action={sendForgot} className="space-y-4">
          <input type="hidden" name="next" value={recoverNext} />
          <input type="hidden" name="recover" value="1" />
          <Field label="E-mail cadastrado" icon={<Mail className="h-4 w-4" />}>
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="seu@email.com"
              className={inputClass}
            />
          </Field>
          <Captcha resetKey={forgotSent} />
          {forgotSent.error && <Alert kind="error">{forgotSent.error}</Alert>}
          <button type="submit" disabled={sendingForgot} className={primaryButton} style={primaryStyle}>
            {sendingForgot ? "Enviando..." : "Enviar código de recuperação"}
          </button>
        </form>
      </>
    )}
    </>
  );
}

/** "Problemas com meu acesso": o recado chega no e-mail de alertas do administrador. */
function AccessHelp({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<AccessHelpState, FormData>(sendAccessHelp, {});
  const small =
    "w-full rounded-xl border border-white/[0.1] bg-black/25 px-3.5 py-2.5 text-[14px] text-white placeholder:text-white/35 focus:border-amber-300/60 focus:outline-none";

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.05]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 rounded-xl p-3.5 text-left transition hover:bg-white/[0.04]"
      >
        <MessageCircle className="h-5 w-5 shrink-0 text-rose-300" />
        <div className="flex-1">
          <div className="text-[13.5px] font-semibold text-white">Problemas com meu acesso</div>
          <div className="text-[11.5px] text-white/55">Mande um recado para o suporte por e-mail</div>
        </div>
        <ChevronDown className={`h-4 w-4 shrink-0 text-white/40 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open &&
        (state.ok ? (
          <p className="mx-3.5 mb-3.5 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-200">
            Recebemos seu pedido. O suporte vai responder no e-mail ou no WhatsApp que você informou.
          </p>
        ) : (
          <form key={JSON.stringify(state.values ?? {})} action={action} className="space-y-2.5 px-3.5 pb-3.5">
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
            <input
              name="email"
              type="email"
              required
              defaultValue={state.values?.email ?? email}
              autoComplete="email"
              inputMode="email"
              placeholder="E-mail da sua conta"
              aria-label="E-mail da sua conta"
              className={small}
            />
            <input
              name="phone"
              type="tel"
              defaultValue={state.values?.phone}
              autoComplete="tel-national"
              inputMode="tel"
              placeholder="WhatsApp para contato (opcional)"
              aria-label="WhatsApp para contato"
              className={small}
            />
            <textarea
              name="message"
              required
              rows={3}
              maxLength={1500}
              defaultValue={state.values?.message}
              placeholder="O que está acontecendo? Ex.: o código não chega no e-mail"
              aria-label="O que está acontecendo"
              className={`${small} resize-none`}
            />
            {state.error && <p className="text-xs text-red-200">{state.error}</p>}
            <button
              type="submit"
              disabled={pending}
              className="flex h-[42px] w-full items-center justify-center rounded-xl text-[14px] font-semibold text-white transition hover:brightness-110 disabled:opacity-60"
              style={primaryStyle}
            >
              {pending ? "Enviando..." : "Enviar para o suporte"}
            </button>
          </form>
        ))}
    </div>
  );
}

function Field({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className={labelClass}>{label}</span>
      <span className="relative block">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/45">{icon}</span>
        {children}
      </span>
    </label>
  );
}

function Alert({ kind, children }: { kind: "error" | "success"; children: React.ReactNode }) {
  return (
    <p
      role={kind === "error" ? "alert" : "status"}
      className={`mb-4 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
        kind === "error"
          ? "border-red-400/30 bg-red-500/10 text-red-200"
          : "border-emerald-400/30 bg-emerald-500/15 text-emerald-200"
      }`}
    >
      {children}
    </p>
  );
}

function Divider() {
  return (
    <div className="my-5 flex items-center gap-3">
      <span className="h-px flex-1 bg-white/[0.08]" />
      <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40">ou</span>
      <span className="h-px flex-1 bg-white/[0.08]" />
    </div>
  );
}

function SupportOption({
  href,
  icon,
  title,
  subtitle,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
}) {
  const external = href.startsWith("http");
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className="flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[0.05] p-3.5 text-left transition hover:bg-white/[0.09]"
    >
      {icon}
      <div>
        <div className="text-[13.5px] font-semibold text-white">{title}</div>
        <div className="text-[11.5px] text-white/55">{subtitle}</div>
      </div>
    </a>
  );
}

/** Salão com marca própria (Premium): mostra o logo e o nome do salão no lugar da Agenda Inteligente. */
function SalonBanner({ brand }: { brand: { name: string; logo_url: string | null } }) {
  return (
    <div className="relative flex h-[206px] w-full select-none flex-col items-center justify-center gap-3 overflow-hidden">
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ background: "radial-gradient(circle at 50% 40%, rgba(147,51,234,0.28), transparent 60%)" }}
      />
      <span className="relative flex h-24 w-24 items-center justify-center rounded-[1.8rem] border border-amber-200/40 bg-[#180d26] shadow-[0_18px_60px_-10px_rgba(168,85,247,0.7)]">
        {brand.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brand.logo_url} alt={brand.name} className="h-20 w-20 rounded-2xl object-cover" />
        ) : (
          <span className="text-3xl font-extrabold text-amber-200">{brand.name.slice(0, 1).toUpperCase()}</span>
        )}
      </span>
      <p className="relative text-[22px] font-extrabold tracking-tight text-white">{brand.name}</p>
    </div>
  );
}

/** Banner com o emblema e o nome Agenda Inteligente. */
function PlatformBanner() {
  return (
    <div className="relative h-[206px] w-full select-none overflow-hidden">
      <svg viewBox="0 0 430 206" className="h-full w-full" fill="none" role="img" aria-label="Agenda Inteligente">
        <defs>
          <linearGradient id="ai-bannerBg" x1="0" y1="0" x2="430" y2="206" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#160B24" />
            <stop offset="52%" stopColor="#26123B" />
            <stop offset="100%" stopColor="#180C26" />
          </linearGradient>
          <linearGradient id="ai-velvet" x1="0" y1="40" x2="430" y2="170" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#9333EA" stopOpacity="0.05" />
            <stop offset="50%" stopColor="#A855F7" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#EC4899" stopOpacity="0.08" />
          </linearGradient>
          <linearGradient id="ai-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="50%" stopColor="#EAB308" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>
          <linearGradient id="ai-goldText" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="55%" stopColor="#E5B96F" />
            <stop offset="100%" stopColor="#B88335" />
          </linearGradient>
          <linearGradient id="ai-glass" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.04" />
          </linearGradient>
          <linearGradient id="ai-purpleCheck" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#A855F7" />
            <stop offset="100%" stopColor="#6D28D9" />
          </linearGradient>
          <linearGradient id="ai-bottomFade" x1="0" y1="150" x2="0" y2="206" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#140A1E" stopOpacity="0" />
            <stop offset="100%" stopColor="#140A1E" stopOpacity="1" />
          </linearGradient>
          <filter id="ai-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="8" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        <rect width="430" height="206" fill="url(#ai-bannerBg)" />

        <g stroke="#FFFFFF" strokeOpacity="0.04" strokeWidth="1">
          <line x1="0" y1="42" x2="430" y2="42" />
          <line x1="0" y1="84" x2="430" y2="84" />
          <line x1="0" y1="126" x2="430" y2="126" />
          <line x1="0" y1="168" x2="430" y2="168" />
          <line x1="65" y1="0" x2="65" y2="206" />
          <line x1="130" y1="0" x2="130" y2="206" />
          <line x1="295" y1="0" x2="295" y2="206" />
          <line x1="365" y1="0" x2="365" y2="206" />
        </g>

        <path d="M-20 135 C 90 65, 190 175, 310 95 C 365 58, 410 78, 450 65 L 450 206 L -20 206 Z" fill="url(#ai-velvet)" />
        <path
          d="M-10 142 C 95 82, 200 178, 320 98 C 375 62, 415 84, 445 72"
          stroke="url(#ai-gold)"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
        <path
          d="M-10 152 C 105 98, 210 185, 335 112 C 385 82, 420 96, 445 88"
          stroke="#C084FC"
          strokeOpacity="0.28"
          strokeWidth="1"
        />

        <circle cx="52" cy="48" r="1.5" fill="#FDE68A" fillOpacity="0.7" />
        <circle cx="188" cy="36" r="1.2" fill="#E9D5FF" fillOpacity="0.6" />
        <circle cx="385" cy="44" r="1.8" fill="#FDE68A" fillOpacity="0.65" />
        <circle cx="345" cy="148" r="1.2" fill="#FDE68A" fillOpacity="0.5" />

        <g transform="translate(215, 76)">
          <circle cx="0" cy="0" r="46" fill="#9333EA" fillOpacity="0.22" filter="url(#ai-glow)" />
          <ellipse
            cx="0"
            cy="2"
            rx="54"
            ry="21"
            transform="rotate(-24)"
            stroke="url(#ai-gold)"
            strokeWidth="2.4"
            strokeOpacity="0.75"
          />
          <rect x="-30" y="-28" width="56" height="54" rx="13" fill="url(#ai-glass)" stroke="url(#ai-gold)" strokeWidth="1.8" />
          <path
            d="M-30 -15 C-30 -22.18 -24.18 -28 -17 -28 H13 C20.18 -28 26 -22.18 26 -15 V-12 H-30 V-15 Z"
            fill="#FFFFFF"
            fillOpacity="0.12"
          />
          <rect x="-16" y="-34" width="5" height="12" rx="2.5" fill="url(#ai-gold)" />
          <rect x="7" y="-34" width="5" height="12" rx="2.5" fill="url(#ai-gold)" />
          <rect x="-20" y="-4" width="10" height="9" rx="2.5" fill="#FFFFFF" fillOpacity="0.16" />
          <rect x="-7" y="-4" width="10" height="9" rx="2.5" fill="#FFFFFF" fillOpacity="0.16" />
          <rect x="6" y="-4" width="11" height="10" rx="3" fill="url(#ai-purpleCheck)" />
          <path d="M9 1 L11 3 L14.5 -1" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="-20" y="9" width="10" height="9" rx="2.5" fill="#FFFFFF" fillOpacity="0.12" />
          <rect x="-7" y="9" width="10" height="9" rx="2.5" fill="#FFFFFF" fillOpacity="0.12" />
          <g transform="translate(22, 16)">
            <circle cx="0" cy="0" r="17" fill="#180D26" stroke="url(#ai-gold)" strokeWidth="2.4" />
            <circle cx="0" cy="0" r="13" stroke="#FDE68A" strokeOpacity="0.25" strokeWidth="0.8" />
            <path d="M0 -8 V0 L5.5 3.5" stroke="#FDE68A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="0" cy="0" r="1.8" fill="#FDE68A" />
          </g>
          <path d="M -49 23 C -26 32, 24 14, 49 -19" stroke="url(#ai-gold)" strokeWidth="2.8" strokeLinecap="round" />
        </g>

        <text x="215" y="156" textAnchor="middle" fill="#FFFFFF" fontSize="24" fontWeight="800" letterSpacing="-0.5">
          Agenda{" "}
          <tspan fill="url(#ai-goldText)" fontWeight="700">
            Inteligente
          </tspan>
        </text>

        <line x1="138" y1="168" x2="205" y2="168" stroke="url(#ai-gold)" strokeOpacity="0.45" strokeWidth="1" />
        <polygon points="215,164 218,168 215,172 212,168" fill="#FDE68A" />
        <line x1="225" y1="168" x2="292" y2="168" stroke="url(#ai-gold)" strokeOpacity="0.45" strokeWidth="1" />

        <rect y="172" width="430" height="34" fill="url(#ai-bottomFade)" />
      </svg>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.2-.1-2.3-.4-3.5z"
      />
    </svg>
  );
}
