import Link from "next/link";
import { signOut } from "@/app/entrar/actions";
import { BrandMark } from "@/components/brand-mark";
import { SalonBanner, SalonLogo } from "@/components/salon-brand";
import { SalonSwitcher } from "@/components/salon-switcher";
import { BottomNav, SideNav } from "@/components/painel-nav";
import { LiveAlerts, PushPrompt } from "@/components/avisos";
import { getSalonAccess } from "@/lib/access";
import { whatsappLink } from "@/lib/format";
import { licenseAlert, licenseContactMessage } from "@/lib/license";
import { vapidPublicKey } from "@/lib/push";
import { can } from "@/lib/permissions";
import { NAV_FEATURE, hasFeature } from "@/lib/plans";
import { getSalonPlan, isPlatformAdmin, requireUser } from "@/lib/session";
import { loadPending } from "@/lib/caixa";
import { supportCounts } from "@/lib/support";
import { switchSalon } from "./trocar-salao";

export const dynamic = "force-dynamic";

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user, membership, memberships } = await requireUser();
  const owner = membership?.role === "owner";
  const stock = !!membership && can(membership, "estoque");
  // atendimentos sem baixa: quem atende vê os seus; dono e recepção, os do salão
  const seeAll = !!membership && can(membership, "agenda_equipe");
  const [plan, admin, { data: license }, { count: unread }, support, { count: lowStock }, pending] = await Promise.all([
    membership ? getSalonPlan(membership.salon.id) : Promise.resolve(null),
    isPlatformAdmin(),
    owner
      ? supabase
          .from("salon_licenses")
          .select("status, next_due")
          .eq("salon_id", membership!.salon.id)
          .maybeSingle<{ status: string; next_due: string | null }>()
      : Promise.resolve({ data: null }),
    // avisos ainda não vistos (novo agendamento, desmarcou...)
    membership
      ? supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null)
      : Promise.resolve({ count: 0 }),
    supportCounts(supabase),
    stock
      ? supabase
          .from("products")
          .select("id", { count: "exact", head: true })
          .eq("salon_id", membership!.salon.id)
          .eq("low", true)
      : Promise.resolve({ count: 0 }),
    membership && (seeAll || membership.professional_id)
      ? loadPending(supabase, membership.salon.id, !seeAll)
      : Promise.resolve([]),
  ]);
  const s = membership?.salon;
  const { level, contact: adminPhone } = s ? await getSalonAccess(s.id) : { level: "liberado", contact: null };
  const salon = s ? { name: s.name, logo_url: s.logo_url, cover_url: s.cover_url ?? null } : null;
  // telas que o plano do salão não libera (quem atende ainda vê os próprios ganhos em Relatórios)
  const locked = Object.entries(NAV_FEATURE)
    .filter(([href, key]) =>
      href === "/painel/relatorios" && !owner && membership?.professional_id
        ? !hasFeature(plan, key) && !hasFeature(plan, "comissoes")
        : !hasFeature(plan, key),
    )
    .map(([href]) => href);
  const access = {
    owner: !!membership && owner,
    perms: membership?.permissions ?? [],
    admin,
    pro: !!membership?.professional_id,
    badges: {
      "/painel/estoque": locked.includes("/painel/estoque") ? 0 : (lowStock ?? 0),
      "/painel/agenda": pending.length,
    },
    locked,
    only: level === "restrito" ? ["/painel/agenda", "/suporte", "/admin"] : undefined,
  };
  // restrito ou bloqueado tem aviso próprio
  const alert = owner && level === "liberado" ? licenseAlert(license) : null;
  // número do administrador (sem o SQL ou sem número salvo, a faixa fica sem o botão)
  const { data: contact } = alert
    ? await supabase.from("platform_settings").select("whatsapp").maybeSingle<{ whatsapp: string | null }>()
    : { data: null };
  return (
    <div className="min-h-screen pb-24 md:pb-10">
      <header className="print:hidden sticky top-0 z-20 border-b border-stone-200/80 bg-[var(--background)]/90 backdrop-blur dark:border-stone-800">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
          <Link href="/painel" className="flex shrink-0 items-center gap-2">
            {salon ? (
              <>
                <SalonLogo salon={salon} />
                <span className="min-w-0">
                  <span className="block max-w-[11rem] truncate font-display text-lg font-semibold leading-tight sm:max-w-xs">
                    {salon.name}
                  </span>
                  <span className="block text-[10px] font-medium uppercase tracking-[0.2em] text-stone-500">
                    Agenda Inteligente
                  </span>
                </span>
              </>
            ) : (
              <>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-stone-950 ring-1 ring-brand-300/30">
                  <BrandMark className="h-8 w-8" />
                </span>
                <span className="font-display text-lg font-semibold">Agenda Inteligente</span>
              </>
            )}
          </Link>
          <div className="flex shrink-0 items-center gap-3">
            {membership && level === "liberado" && <LiveAlerts userId={user.id} initialUnread={unread ?? 0} />}
            {membership && memberships.length > 1 && (
              <SalonSwitcher
                current={membership.salon.id}
                salons={memberships.map((m) => ({ id: m.salon.id, name: m.salon.name, role: m.role }))}
                action={switchSalon}
              />
            )}
            {admin && !membership && (
              <Link href="/admin" className="text-sm font-medium text-fuchsia-700 dark:text-fuchsia-300">
                Admin
              </Link>
            )}
            <form action={signOut}>
              <button className="text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100">Sair</button>
            </form>
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-7xl gap-6 px-4">
        {membership && level !== "bloqueado" && (
          <aside className="print:hidden sticky top-[65px] hidden h-[calc(100vh-65px)] w-56 shrink-0 overflow-y-auto border-r border-stone-200/80 py-5 pr-4 md:block dark:border-stone-800">
            <SideNav access={access} />
          </aside>
        )}
      <div className="min-w-0 flex-1 py-5">
        {alert && (
          <div
            className={`print:hidden mb-4 rounded-xl border px-4 py-3 text-sm ${
              alert.kind === "error"
                ? "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
                : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
            }`}
          >
            <p>{alert.text}</p>
            {contact?.whatsapp && license && s && (
              <a
                href={whatsappLink(contact.whatsapp, licenseContactMessage(s.name, license))}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex rounded-xl bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-800"
              >
                Falar no WhatsApp
              </a>
            )}
          </div>
        )}
        {level === "restrito" && s && (
          <div className="print:hidden mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
            <p>
              O acesso do salão está restrito: a agenda fica só para consulta e o link não aceita agendamentos novos. Os
              horários já marcados continuam valendo.
            </p>
            {owner && adminPhone && (
              <a
                href={whatsappLink(adminPhone, `Olá! Sou do salão "${s.name}". Quero liberar o acesso à Agenda Inteligente.`)}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex rounded-xl bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-800"
              >
                Falar no WhatsApp
              </a>
            )}
          </div>
        )}
        {membership && level === "liberado" && <PushPrompt publicKey={vapidPublicKey()} />}
        {support.unread > 0 && (
          <Link
            href="/suporte"
            className="print:hidden mb-4 flex items-center justify-between gap-3 rounded-xl border border-fuchsia-200 bg-fuchsia-50 px-4 py-3 text-sm text-fuchsia-900 dark:border-fuchsia-900 dark:bg-fuchsia-950 dark:text-fuchsia-200"
          >
            <span>
              {support.unread === 1
                ? "O suporte respondeu seu chamado."
                : `O suporte respondeu ${support.unread} chamados seus.`}
            </span>
            <span className="shrink-0 font-semibold">Ver ›</span>
          </Link>
        )}
        {salon && (
          <div className="print:hidden">
            <SalonBanner salon={salon} />
          </div>
        )}
        {children}
      </div>
      </div>
      <div className="print:hidden">
        {membership && level !== "bloqueado" && <BottomNav access={access} />}
      </div>
    </div>
  );
}
