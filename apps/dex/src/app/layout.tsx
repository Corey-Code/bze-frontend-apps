import type {Metadata, Viewport} from "next";
import {Inter, JetBrains_Mono} from "next/font/google"

import {appRobots} from "@bze/bze-ui-kit/server";

import {Providers} from "./providers";
import {SHARE_IMAGE} from "@/lib/share-image";
import {SWAP_LAYOUT_SCRIPT} from "@/components/swap-layout/swap-layout";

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

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://dex.getbze.com";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Testnet is never indexed nor followed; a page may only tighten this.
  robots: appRobots(),
  title: "BZE DEX - Decentralized Exchange | Swap, Trade, Stake & Earn",
  description: "BZE DEX is a comprehensive decentralized exchange platform on BeeZee blockchain. Swap tokens with AMM liquidity pools, trade on order book DEX, stake your coins, and provide liquidity to earn rewards. Fast, secure, and high-performance DeFi trading.",
  keywords: "BZE, BeeZee, DEX, decentralized exchange, AMM, automated market maker, order book, DeFi, swap tokens, stake, staking, liquidity provider, liquidity pools, crypto trading, blockchain, BZE coin",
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
    siteName: "BZE DEX",
    url: "/",
    title: "BZE DEX - Decentralized Exchange | Swap, Trade, Stake & Earn",
    description: "Trade on BZE DEX: Swap tokens with AMM pools, trade on order book, stake coins, and earn rewards as a liquidity provider. Built on the fast and secure BeeZee blockchain.",
    images: [SHARE_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "BZE DEX - Decentralized Exchange | Swap, Trade, Stake & Earn",
    description: "Trade on BZE DEX: Swap tokens with AMM pools, trade on order book, stake coins, and earn rewards as a liquidity provider.",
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
          <head>
            {/* Puts the stored swap-page layout on <html> before the first paint (no flash of the default). */}
            <script dangerouslySetInnerHTML={{__html: SWAP_LAYOUT_SCRIPT}} />
          </head>
          <body suppressHydrationWarning>
            <Providers>{children}</Providers>
          </body>
      </html>
  )
}
