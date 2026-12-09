import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ErrorReporter } from "@/components/error-reporter";
import { VersionWatcher } from "@/components/version-watcher";
import "./globals.css";

// Fontes guardadas no projeto (licença OFL): o build não depende de baixar do Google
// Fonts, que às vezes falhava na Vercel ("Cannot read properties of null").
const inter = localFont({
  src: "../fonts/inter-latin.woff2",
  variable: "--font-inter",
  weight: "100 900",
  display: "swap",
});
const playfair = localFont({
  src: "../fonts/playfair-display-latin.woff2",
  variable: "--font-playfair",
  weight: "400 900",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Agenda Inteligente",
  description: "Agendamento online para salões, barbearias, manicures e sobrancelhas.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/brand/agenda-inteligente-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/brand/agenda-inteligente-180.png", sizes: "180x180", type: "image/png" }],
  },
};

// Página do tamanho da tela do aparelho, sem zoom inicial. O zoom com os dedos continua
// liberado (acessibilidade); a largura certa vem do CSS, sem nada maior que a tela.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1c1917",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className={`${inter.variable} ${playfair.variable} font-sans antialiased`}>
        {children}
        <ErrorReporter />
        <VersionWatcher />
      </body>
    </html>
  );
}
