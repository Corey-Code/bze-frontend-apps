/**
 * Server-safe exports from @bze/bze-ui-kit.
 *
 * Import via `@bze/bze-ui-kit/server` — this entry point contains NO
 * React, Chakra, or client-side code, so it's safe to use in Next.js
 * API routes and other server contexts.
 */
export { createSkipProxyHandler } from './utils/skip_proxy';
export { createScanRouteProxyHandler } from './utils/scan_proxy';
export type { ScanProxyFetcher, ScanProxyRoute, ScanRouteProxyOptions } from './utils/scan_proxy';
export { SHARE_IMAGE_PATH, SHARE_IMAGE_VERSION_ENV, shareImageVersion, versionedShareImageUrl } from './utils/share_image';
export { assertUsdTokenForBuild, PRODUCTION_BUILD_PHASE, USD_TOKEN_ENV } from './utils/build_guard';
export { appRobots, isTestnetBuild, robotsFloor, TESTNET_ROBOTS, tightenRobots } from './utils/robots';
export type { RobotsRules, RobotsValue } from './utils/robots';
