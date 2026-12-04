// Manifesto do site geral (donos de salão: o atalho abre o painel). Cada salão tem o seu em /[slug]/app.webmanifest
// (definido no layout do salão), que substitui este nas páginas do salão.
export function GET() {
  const manifest = {
    name: "Agenda Inteligente",
    short_name: "Agenda",
    description: "Painel do salão: agenda, clientes e serviços.",
    start_url: "/painel",
    display: "standalone",
    background_color: "#0b0614",
    theme_color: "#7c3aed",
    lang: "pt-BR",
    icons: [
      { src: "/brand/agenda-inteligente-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/agenda-inteligente-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/agenda-inteligente-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
