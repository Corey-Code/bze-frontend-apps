import {versionedShareImageUrl} from "@bze/bze-ui-kit/server";

/**
 * The link-preview image (og:image, twitter:image), versioned with the first 8 hex digits of the
 * file's SHA-256: Discord, X, Telegram, Facebook and LinkedIn cache a share image by its URL, so a
 * new image under the old URL keeps showing the old one for weeks. next.config.ts hashes
 * `public/images/og-image.png` at build time and inlines it as NEXT_PUBLIC_OG_IMAGE_VERSION, so
 * replacing the file changes the URL by itself. The layout's metadataBase makes it absolute.
 */
export const SHARE_IMAGE = {
    url: versionedShareImageUrl(process.env.NEXT_PUBLIC_OG_IMAGE_VERSION),
    width: 1200,
    height: 630,
    alt: "BeeZee Factory logo, factory.getbze.com",
};
