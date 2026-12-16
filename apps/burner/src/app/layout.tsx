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

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://burner.getbze.com";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Testnet is never indexed nor followed; a page may only tighten this.
  robots: appRobots(),
  title: "Burner | BeeZee Blockchain",
  description: "BZE is a community-driven network committed to reducing supply through regular token burns, often executed via governance proposals. Taxes from token creation, trading, and other on-chain activity are directed to the community pool or burn address. The Burner App also features burning raffles, where users can voluntarily contribute tokens for a chance to win a share of the burned amount — combining deflationary impact with gamified incentives.",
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
    siteName: "BeeZee Burner",
    url: "/",
    title: "Burner | BeeZee Blockchain",
    description: "BZE is a community-driven network committed to reducing supply through regular token burns. Features burning raffles where users can contribute tokens for a chance to win.",
    images: [SHARE_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "Burner | BeeZee Blockchain",
    description: "BZE is a community-driven network committed to reducing supply through regular token burns. Features burning raffles where users can contribute tokens for a chance to win.",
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
