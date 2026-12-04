import type { Metadata, Viewport } from "next";
import { Inter, Playfair_Display } from "next/font/google";
import { ErrorReporter } from "@/components/error-reporter";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const playfair = Playfair_Display({ variable: "--font-playfair", subsets: ["latin"], weight: ["500", "600", "700"] });

export const metadata: Metadata = {
  title: "Agenda Inteligente",
  description: "Agendamento online para salões, barbearias, manicures e sobrancelhas.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/brand/agenda-inteligente-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/brand/agenda-inteligente-180.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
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
      </body>
    </html>
  );
}
