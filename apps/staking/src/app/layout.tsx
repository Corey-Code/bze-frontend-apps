import type {Metadata, Viewport} from "next";
import {Inter, JetBrains_Mono} from "next/font/google"

import {appRobots} from "@bze/bze-ui-kit/server";

import {Providers} from "./providers";
import {SHARE_IMAGE} from "@/lib/share-image";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["500"],
  display: "swap",
  variable: "--font-mono",
})

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://staking.getbze.com";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Testnet is never indexed nor followed; a page may only tighten this.
  robots: appRobots(),
  title: "Staking | BeeZee Blockchain",
  description: "Stake your BZE tokens on the BeeZee blockchain. Delegate to validators, earn staking rewards, manage your delegations, and participate in network security.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/images/favicon-32.png", type: "image/png", sizes: "32x32" },
      { url: "/images/favicon-16.png", type: "image/png", sizes: "16x16" },
    ],
    apple: "/images/apple-touch-icon.png",
  },
  openGraph: {
    type: "website",
    siteName: "BeeZee Staking",
    url: "/",
    title: "Staking | BeeZee Blockchain",
    description: "Stake your BZE tokens on the BeeZee blockchain. Delegate to validators, earn staking rewards, and participate in network security.",
    images: [SHARE_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "Staking | BeeZee Blockchain",
    description: "Stake your BZE tokens on the BeeZee blockchain. Delegate to validators, earn staking rewards, and participate in network security.",
    images: [SHARE_IMAGE.url],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({children}: { children: React.ReactNode }) {
    return (
      <html className={`${inter.className} ${inter.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
          <body>
            <Providers>{children}</Providers>
          </body>
      </html>
  )
}
