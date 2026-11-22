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
  themeColor: "#3b2a21",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-AR">
      {/* Browser extensions can add attributes to the body before hydration. */}
      <body className="antialiased" suppressHydrationWarning>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
