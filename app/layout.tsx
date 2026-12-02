import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Analytics } from "@vercel/analytics/next";
import { Toaster } from "sonner";

import { ThemeProvider } from "@/components/theme/theme-provider";
import { SITE_URL } from "@/lib/navigation/site";
import { BRAND } from "@/lib/registry";

import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: BRAND.name,
  title: { default: `${BRAND.name}: ${BRAND.tagline}`, template: `%s · ${BRAND.name}` },
  description: BRAND.description,
  openGraph: { siteName: BRAND.name, type: "website", title: BRAND.name, description: BRAND.description },
  twitter: { card: "summary", title: BRAND.name, description: BRAND.description },
  icons: {
    icon: [{ url: "/icon.svg?v=brand-mark", type: "image/svg+xml" }],
    shortcut: "/icon.svg?v=brand-mark",
    apple: "/icon.svg?v=brand-mark",
  },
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
        {/* In development the analytics script comes from Vercel's CDN and records nothing; keep every page same-origin. */}
        {process.env.NODE_ENV === "production" && <Analytics />}
      </body>
    </html>
  );
}
