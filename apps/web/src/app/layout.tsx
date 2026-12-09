import type { Metadata, Viewport } from "next";
import { Roboto, Roboto_Slab } from "next/font/google";
import "./globals.css";
import { PageTracker } from "@/components/page-tracker";

const roboto = Roboto({ subsets: ["latin"], weight: ["400", "500", "700"], variable: "--font-roboto", display: "swap" });
const robotoSlab = Roboto_Slab({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-roboto-slab", display: "swap" });

export const metadata: Metadata = {
  title: { default: "MPWatcher · Alertas inteligentes de licitaciones", template: "%s · MPWatcher" },
  description:
    "Monitoreo automático de licitaciones de Mercado Público para pymes. Te avisamos cuando aparece una oportunidad que calza con tu negocio.",
};

export const viewport: Viewport = { themeColor: "#0a2a4f" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CL" className={`${roboto.variable} ${robotoSlab.variable}`}>
      <body className="min-h-dvh antialiased">
        {children}
        <PageTracker />
      </body>
    </html>
  );
}
