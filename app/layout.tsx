import type { Metadata, Viewport } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import localFont from "next/font/local";
import { ClientBoot } from "@/components/ClientBoot";
import { EARLY_TYPING_SCRIPT } from "@/lib/early-typing";
import { HAND_BOOT_SCRIPT } from "@/lib/hand";
import { LOOK_BOOT_SCRIPT, THEME_COLOR } from "@/lib/look";
import { startupImage } from "@/lib/splash";
import "./globals.css";

// Libre Caslon Condensed (OFL, app/fonts): not in next/font/google's list yet, so it is served from the repo.
const display = localFont({
  src: "./fonts/libre-caslon-condensed-latin-wght-normal.woff2",
  weight: "400 700",
  variable: "--font-caslon",
  display: "swap",
});

const sans = Schibsted_Grotesk({
  subsets: ["latin"],
  variable: "--font-schibsted",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Basket", template: "%s · Basket" },
  description: "Family meal planning and grocery ordering.",
  icons: { apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Basket", statusBarStyle: "default", startupImage },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable}`} data-look="auto" suppressHydrationWarning>
      <head>
        <script data-look-boot dangerouslySetInnerHTML={{ __html: LOOK_BOOT_SCRIPT }} />
        <script data-hand-boot dangerouslySetInnerHTML={{ __html: HAND_BOOT_SCRIPT }} />
        <script data-early-typing dangerouslySetInnerHTML={{ __html: EARLY_TYPING_SCRIPT }} />
      </head>
      <body className="min-h-dvh flex flex-col">
        <ClientBoot />
        {children}
      </body>
    </html>
  );
}
