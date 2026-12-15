// Server side: the Factory's `/api/scan/*` route forwards the DAO reads to BZE Scan's API (which
// sends no CORS headers for this app): the DAO name search, the DAOs that vote with a staking
// source and the open DAO proposals. Only those routes pass, each with its own query
// parameters (a repeated one stays repeated). Every answer is read fresh. The handler itself is
// ui-kit's, shared with the DEX; only the route list is the Factory's.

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
// `member` on the DAO list is only the probe for a Scan that has the filters; `q` is the name search.
const ROUTES: ScanProxyRoute[] = [
    [/^daos$/, ["q", "source", "member", ...PAGE]],
    [/^dao-proposals$/, ["status", ...PAGE]],
];

export const createScanProxyHandler = (options: ScanProxyOptions) => createScanRouteProxyHandler({...options, routes: ROUTES});
