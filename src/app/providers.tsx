"use client";

import dynamic from "next/dynamic";
import { SessionProvider } from "next-auth/react";
import { ThemeProvider } from "next-themes";

import NextTopLoader from "nextjs-toploader";
import { MobileViewport } from "@/components/layout/MobileViewport";

const Toaster = dynamic(() => import("sonner").then(module => module.Toaster), { ssr: false });

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <ThemeProvider
        attribute="class"
        defaultTheme="light"
        enableSystem
        disableTransitionOnChange
      >
        <MobileViewport />
        <NextTopLoader
          color="var(--color-primary, #2563eb)"
          initialPosition={0.08}
          crawlSpeed={200}
          height={3}
          crawl={true}
          showSpinner={false}
          easing="ease"
          speed={200}
          shadow="0 0 10px var(--color-primary, #2563eb),0 0 5px var(--color-primary, #2563eb)"
        />
        {children}
        <Toaster richColors position="top-right" />
      </ThemeProvider>
    </SessionProvider>
  );
}
