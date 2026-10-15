import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Analytics } from "@vercel/analytics/next";
import { Toaster } from "sonner";

import { ThemeProvider } from "@/components/theme-provider";

import "./globals.css";

export const metadata: Metadata = {
  title: "Hell Yeah PDF",
  description: "Your complete PDF workspace.",
  icons: {
    icon: [{ url: "/icon.svg?v=phosphor", type: "image/svg+xml" }],
    shortcut: "/icon.svg?v=phosphor",
    apple: "/icon.svg?v=phosphor",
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
        <Analytics />
      </body>
    </html>
  );
}
