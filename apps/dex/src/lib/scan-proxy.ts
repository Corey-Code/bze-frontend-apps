// Server side: the DEX app's `/api/scan/*` route forwards the two DAO reads of the staking
// dialogs to BZE Scan's API (which sends no CORS headers for this app): the DAOs that vote with
// a staking source and the open DAO proposals. Only those routes pass, each with its own query
// parameters (a repeated one stays repeated). Every answer is read fresh. The handler itself is
// ui-kit's, shared with the Factory; only the route list is the DEX's.

import {createScanRouteProxyHandler, type ScanProxyFetcher, type ScanProxyRoute} from "@bze/bze-ui-kit/server";

export type Fetcher = ScanProxyFetcher;

export interface ScanProxyOptions {
    /** BZE Scan's base URL (no trailing slash needed). */
    baseUrl: string;
    fetcher?: Fetcher;
    timeoutMs?: number;
}

const PAGE = ["cursor", "limit"];

// Path pattern → the query parameters forwarded for it.
// `member` on the DAO list is only the probe for a Scan that has the `source` filter.
const ROUTES: ScanProxyRoute[] = [
    [/^daos$/, ["source", "member", ...PAGE]],
    [/^dao-proposals$/, ["status", ...PAGE]],
];

export const createScanProxyHandler = (options: ScanProxyOptions) => createScanRouteProxyHandler({...options, routes: ROUTES});
