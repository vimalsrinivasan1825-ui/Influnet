import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Script from "next/script";
import { BOOT_SCRIPT } from "@/lib/role";
import GoogleAnalytics from "@/components/analytics/google-analytics";
import "./globals.css";


// Apple's own typeface (SF Pro) is what Apple.com uses and it cannot be shipped
// as a webfont, so Apple devices get it from the system stack (see globals.css).
// Everyone else falls back to Inter, its closest open match.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  // Without this, relative Open Graph images (e.g. /join's event card) are
  // resolved against http://localhost:3000 and link previews show no image.
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://influnet.io"),
  title: "Influnet — Run creator collaborations like a business",
  description:
    "Influnet is where Indian brands and verified creators find each other, agree terms, and deliver campaigns — with every step on the record.",
  openGraph: {
    title: "Influnet — Run creator collaborations like a business",
    description:
      "Where brands and verified creators find each other, agree terms, and deliver campaigns — with every step on the record.",
    type: "website",
  },
  twitter: {
    title: "Influnet",
    description: "Run creator collaborations like a business.",
    card: "summary_large_image",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} antialiased`}
    >
      <body>
        {/* Before hydration: returning-visitor redirect and the intro flag. */}
        <Script id="influnet-boot" strategy="beforeInteractive">
          {BOOT_SCRIPT}
        </Script>
        {children}
        {/* Inert until NEXT_PUBLIC_GA_MEASUREMENT_ID is set at build time. */}
        <GoogleAnalytics />
      </body>

    </html>
  );
}
