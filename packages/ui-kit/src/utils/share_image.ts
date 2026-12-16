/**
 * Versioned share-image URLs (og:image, twitter:image).
 *
 * X, Telegram, Discord, Facebook and LinkedIn cache a link preview's image by its URL, so a
 * new image served under an unchanged URL keeps showing the old one for weeks. Each app's
 * `next.config.ts` hashes its `public/images/og-image.png` at build time
 * (`shareImageVersion`) and inlines the result as `NEXT_PUBLIC_OG_IMAGE_VERSION`; the
 * layout metadata then serves the image as `/images/og-image.png?v=<hash>`
 * (`versionedShareImageUrl`). Replacing the file changes the URL by itself.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

/** The path every app serves its share image at, relative to its `public/` dir. */
export const SHARE_IMAGE_PATH = '/images/og-image.png'

/** The env var `next.config.ts` inlines the share image's version into. */
export const SHARE_IMAGE_VERSION_ENV = 'NEXT_PUBLIC_OG_IMAGE_VERSION'

/** The share image's version: the first 8 hex digits of the file's SHA-256. */
export function shareImageVersion(file: string): string {
    return createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 8)
}

/**
 * `path?v=<version>`. Throws without a version: an unversioned share image is exactly the
 * stale-preview bug this exists to prevent, so a build that lost the version must fail.
 */
export function versionedShareImageUrl(version: string | undefined, path: string = SHARE_IMAGE_PATH): string {
    if (!version || !/^[0-9a-f]+$/.test(version)) {
        throw new Error(`share image version must be a hex hash, got ${JSON.stringify(version)}`)
    }

    return `${path}?v=${version}`
}
