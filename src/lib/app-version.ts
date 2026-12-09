/**
 * Identifica cada publicação do app na Vercel. Fica gravado na página no momento do build
 * (next.config) e o servidor informa o atual em /api/versao.
 */
export const APP_VERSION =
  process.env.NEXT_PUBLIC_APP_VERSION || process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || "dev";
