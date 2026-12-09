import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // versão desta publicação: a página aberta compara com /api/versao para saber se o app mudou
  env: {
    NEXT_PUBLIC_APP_VERSION: process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || "dev",
  },
  experimental: {
    // fotos dos serviços/salão (já chegam reduzidas pelo navegador)
    serverActions: { bodySizeLimit: "8mb" },
  },
  // a tela de convites passou para a área do administrador
  async redirects() {
    return [{ source: "/painel/convites", destination: "/admin/convites", permanent: false }];
  },
  // cabeçalhos de segurança básicos em todas as páginas
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
        ],
      },
    ];
  },
};

export default nextConfig;
