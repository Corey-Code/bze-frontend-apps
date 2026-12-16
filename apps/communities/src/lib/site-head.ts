import {versionedShareImageUrl} from "@bze/bze-ui-kit/server";

/** The site-wide head texts, shared by the root layout and the pages that refine them. */
export const SITE_NAME = "BeeZee Communities";
export const SITE_TITLE = "Communities | BeeZee Blockchain";
export const SITE_DESCRIPTION =
    "Every token created on the BeeZee blockchain has its own community page: supply, staking rewards, burns, and a built-in way to get the token.";
export const HIDDEN_SITE_DESCRIPTION =
    "Discover, join, and grow communities on the BeeZee blockchain. BeeZee Communities is coming soon.";
/**
 * The share image, versioned with the first 8 hex digits of the file's SHA-256: X, Telegram, Discord,
 * Facebook and LinkedIn cache a share image by its URL, so a new image under the old URL keeps showing
 * the old one for weeks. next.config.ts hashes `public/images/og-image.png` at build time and inlines it
 * as NEXT_PUBLIC_OG_IMAGE_VERSION, so replacing the file changes the URL by itself.
 */
export const SITE_OG_IMAGE = {
    url: versionedShareImageUrl(process.env.NEXT_PUBLIC_OG_IMAGE_VERSION),
    width: 1200,
    height: 630,
    alt: "BeeZee Communities logo, communities.getbze.com",
};
