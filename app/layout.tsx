import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Analytics } from "@vercel/analytics/next";
import { Toaster } from "sonner";

import { ThemeProvider } from "@/components/theme/theme-provider";

import "./globals.css";

export const metadata: Metadata = {
  title: "Hell Yeah PDF",
  description: "Your complete PDF workspace.",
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
