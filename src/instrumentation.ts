import type { Instrumentation } from "next";

export function register() {}

/** Toda falha no servidor (páginas, ações, rotas) vai para a tela "Falhas" do administrador. */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const e = err as Error & { digest?: string };
  // Avisos internos do Next (redirecionar, página não encontrada) não são falhas.
  if (/NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR|DYNAMIC_SERVER_USAGE/.test(`${e?.digest ?? ""} ${e?.message ?? ""}`)) return;
  const { reportError } = await import("@/lib/report-error");
  await reportError({
    source: "servidor",
    message: e?.message || String(err),
    path: request.path,
    digest: e?.digest ?? null,
    details: {
      method: request.method,
      routerKind: context.routerKind,
      routePath: context.routePath,
      routeType: context.routeType,
      stack: (e?.stack ?? "").split("\n").slice(0, 6).join("\n"),
    },
  });
  // alerta na hora ao administrador (só no servidor Node: web-push não roda no edge)
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { deliverAdminAlerts } = await import("@/lib/admin-alert");
    await deliverAdminAlerts();
  }
};
