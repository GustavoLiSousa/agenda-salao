import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSalonAccess } from "@/lib/access";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { can, type Permission } from "@/lib/permissions";
import type { Salon } from "@/lib/types";
import type { SalonPlan } from "@/lib/plans";

export type Membership = {
  role: "owner" | "professional";
  professional_id: string | null;
  permissions: string[];
  salon: Salon;
};

/** Cookie com o salão escolhido por quem trabalha (ou é dono) em mais de um. */
export const SALON_COOKIE = "salao_atual";

/** Usuário logado + salão em uso + todos os salões dele. Sem login vai para /entrar. (Uma vez por requisição.) */
export const requireUser = cache(async () => {
  if (!isSupabaseConfigured()) redirect("/entrar");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/entrar");

  const [{ data }, store] = await Promise.all([
    supabase
      .from("salon_members")
      .select("role, professional_id, permissions, salon:salons(*)")
      .eq("user_id", user.id)
      .order("created_at")
      .returns<Membership[]>(),
    cookies(),
  ]);
  const memberships = (data ?? []).filter((m) => m.salon);
  const chosen = store.get(SALON_COOKIE)?.value;
  const membership = memberships.find((m) => m.salon.id === chosen) ?? memberships[0] ?? null;

  return { supabase, user, membership, memberships };
});

/** O usuário é o administrador da plataforma? (Uma vez por requisição.) */
export const isPlatformAdmin = cache(async () => {
  const { supabase } = await requireUser();
  const { data } = await supabase.rpc("is_platform_admin");
  return !!data;
});

/**
 * Igual ao requireUser, mas exige já ter um salão. O administrador sem salão vai para a área dele.
 * Salão com acesso restrito ou bloqueado pelo administrador não passa daqui, nem nas ações que gravam;
 * só a consulta da agenda (`readOnlyOk`) abre no restrito.
 */
export async function requireSalon({ readOnlyOk = false }: { readOnlyOk?: boolean } = {}) {
  const ctx = await requireUser();
  if (!ctx.membership) redirect((await isPlatformAdmin()) ? "/admin" : "/painel/novo-salao");
  const { level } = await getSalonAccess(ctx.membership.salon.id);
  if (level === "bloqueado") redirect("/painel/suspenso");
  if (level === "restrito" && !readOnlyOk) redirect("/painel/agenda");
  return { ...ctx, membership: ctx.membership };
}

/** Páginas só do dono (serviços, equipe, pacotes, ajustes...). Profissional volta para o início. */
export async function requireOwner() {
  const ctx = await requireSalon();
  if (ctx.membership.role !== "owner") redirect("/painel");
  return ctx;
}

/** Páginas que o dono pode liberar para o funcionário (ex.: tabela de preços). */
export async function requirePermission(p: Permission) {
  const ctx = await requireSalon();
  if (!can(ctx.membership, p)) redirect("/painel");
  return ctx;
}

/** Área do administrador da plataforma. Quem não é volta para o painel. */
export async function requireAdmin() {
  const ctx = await requireUser();
  if (!(await isPlatformAdmin())) redirect("/painel");
  return ctx;
}

/** Plano do salão em uso (recursos liberados e limite de profissionais). Uma vez por requisição. */
export const getSalonPlan = cache(async (salonId: string): Promise<SalonPlan | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("salon_plan", { p_salon: salonId }).maybeSingle<SalonPlan>();
  // banco ainda sem a parte de planos: tudo liberado
  if (error || !data) return null;
  // com plano escolhido vale o plano, inclusive no teste (banco antigo dizia "tudo liberado")
  return { ...data, features: data.features ?? [], all_access: !data.plan_key };
});
