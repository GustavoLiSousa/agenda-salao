import { ImageResponse } from "next/og";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { brandSvgDataUrl } from "@/lib/brand-svg";

// Ícone do atalho do salão: o logo do salão; sem logo (ou em formato que não
// dá para usar), o logo da Agenda Inteligente.
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(request.url);
  const size = [180, 192, 512].includes(Number(url.searchParams.get("size"))) ? Number(url.searchParams.get("size")) : 192;
  const maskable = url.searchParams.has("maskable");

  let name = "A";
  let logo: string | null = null;
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("salons")
      .select("name, logo_url")
      .eq("slug", slug)
      .maybeSingle<{ name: string; logo_url: string | null }>();
    if (data) {
      name = data.name;
      if (data.logo_url) logo = await asDataUrl(data.logo_url);
    }
  }

  // ícone "maskable": o celular recorta as bordas, então o logo fica menor no centro
  const inner = maskable ? Math.round(size * 0.7) : size;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: logo ? "#1c1917" : "#140b26",
        }}
      >
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} width={inner} height={inner} alt="" style={{ objectFit: "cover" }} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brandSvgDataUrl("vivid")} width={Math.round(inner * 0.8)} height={Math.round(inner * 0.8)} alt={name} />
        )}
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=86400" } },
  );
}

async function asDataUrl(src: string) {
  try {
    const res = await fetch(src, { cache: "no-store" });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/image\/(png|jpe?g)/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 4_000_000) return null;
    return `data:${type.split(";")[0]};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}
