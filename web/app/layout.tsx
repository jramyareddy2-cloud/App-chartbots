import type { Metadata, Viewport } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import "./globals.css";
import { AppProvider } from "@/components/app-provider";
import { SiteHeader } from "@/components/site-header";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";

const schibsted = Schibsted_Grotesk({ variable: "--font-schibsted", subsets: ["latin"], weight: ["400", "500", "700", "800"] });

export const metadata: Metadata = {
  title: "Meridian cloud ops",
  description: "Provision and troubleshoot Google Cloud and Azure from one console. A Claude agent answers in A2UI; runbooks are scripted.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={schibsted.variable}>
      <body className={`font-sans min-h-screen overflow-x-clip antialiased`}>
        <TooltipProvider>
          <AppProvider>
            <SiteHeader />
            <main className="mx-auto max-w-[1280px] px-4 pt-6 pb-16 sm:px-[4vw] sm:pt-10">{children}</main>
            <Toaster position="bottom-center" />
          </AppProvider>
        </TooltipProvider>
      </body>
    </html>
  );
}
