import type { Metadata } from "next";
import { brandStyle, getSalonBrand } from "@/lib/brand";
import { salonFeatures } from "@/lib/plan-public";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";

// Cada salão vira um "app" próprio na tela do celular: nome, ícone e
// endereço inicial do salão (em vez do site geral).
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  if (!isSupabaseConfigured() || !/^[a-z0-9-]{3,60}$/.test(slug)) return {};
  const supabase = await createClient();
  const { data } = await supabase.from("salons").select("id, name").eq("slug", slug).maybeSingle<{ id: string; name: string }>();
  if (!data) return {};
  // "App do salão no celular" é recurso do plano: sem ele, nada de atalho próprio
  const app = (await salonFeatures(data.id))("app_instalavel");
  return {
    ...(app
      ? {
          manifest: `/${slug}/app.webmanifest`,
          appleWebApp: { capable: true, title: data.name, statusBarStyle: "black-translucent" as const },
        }
      : {}),
    icons: {
      icon: [{ url: `/${slug}/pwa-icon?size=192`, sizes: "192x192", type: "image/png" }],
      apple: [{ url: `/${slug}/pwa-icon?size=180`, sizes: "180x180", type: "image/png" }],
    },
  };
}

// Marca própria: a cor do salão vira a cor de destaque de todas as telas dele.
export default async function SalonLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const brand = await getSalonBrand(slug);
  const style = brandStyle(brand?.brand_color, brand?.brand_color_2);
  return style ? <div style={style}>{children}</div> : children;
}
