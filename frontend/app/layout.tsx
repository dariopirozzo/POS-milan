import type { Metadata, Viewport } from "next";
import "@fontsource/pt-sans/latin-400.css";
import "@fontsource/pt-sans/latin-700.css";
import "@fontsource/pt-sans/latin-400-italic.css";
import "@fontsource/pt-sans/latin-700-italic.css";

import { AppProviders } from "@/app/providers";
import "@/app/globals.css";

export const metadata: Metadata = {
  title: {
    default: "Milan",
    template: "%s | Milan",
  },
  description: "Punto de venta de Perfumería Milan.",
  manifest: "/manifest.json",
  icons: {
    icon: "/milan-icon.svg",
    apple: "/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Milan",
  },
};

export const viewport: Viewport = {
  themeColor: "#513d30",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-AR">
      <body className="antialiased">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
