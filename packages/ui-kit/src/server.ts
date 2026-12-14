/**
 * Server-safe exports from @bze/bze-ui-kit.
 *
 * Import via `@bze/bze-ui-kit/server` — this entry point contains NO
 * React, Chakra, or client-side code, so it's safe to use in Next.js
 * API routes and other server contexts.
 */
export { createSkipProxyHandler } from './utils/skip_proxy';
export { SHARE_IMAGE_PATH, SHARE_IMAGE_VERSION_ENV, shareImageVersion, versionedShareImageUrl } from './utils/share_image';
export { assertUsdTokenForBuild, PRODUCTION_BUILD_PHASE, USD_TOKEN_ENV } from './utils/build_guard';
