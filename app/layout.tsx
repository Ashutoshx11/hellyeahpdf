import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Analytics } from "@vercel/analytics/next";
import { Toaster } from "sonner";

import { ThemeProvider } from "@/components/theme/theme-provider";
import { SITE_URL, shareMetadata } from "@/lib/navigation/site";
import { BRAND } from "@/lib/registry";

import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: BRAND.name,
  title: { default: `${BRAND.name}: ${BRAND.tagline}`, template: `%s · ${BRAND.name}` },
  description: BRAND.description,
  ...shareMetadata({ title: `${BRAND.name}: ${BRAND.tagline}`, description: BRAND.description }),
  icons: {
    icon: [{ url: "/icon.svg?v=brand-mark", type: "image/svg+xml" }],
    shortcut: "/icon.svg?v=brand-mark",
    apple: [{ url: "/brand/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0d0d0d" },
    { media: "(prefers-color-scheme: light)", color: "#f0f0f0" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full">
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
          {children}
          <Toaster
            position="bottom-center"
            toastOptions={{
              classNames: {
                toast: "app-toast",
                description: "app-toast-description",
                icon: "app-toast-icon",
              },
            }}
          />
        </ThemeProvider>
        {/* Vercel serves /_vercel/insights/script.js only on its own hosting (VERCEL is set there at build time); a
            self-hosted build would ask for it on every page and get a 404. In development it records nothing. */}
        {process.env.NODE_ENV === "production" && process.env.VERCEL === "1" && <Analytics />}
      </body>
    </html>
  );
}
