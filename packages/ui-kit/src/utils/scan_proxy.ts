/**
 * Server-side BZE Scan proxy handler factory for Next.js App Router: the plain kind, shared by
 * the apps whose `/api/scan/*` route only forwards a short list of Scan's `/api/v1` routes
 * (Scan sends no CORS headers for the apps). Only the listed routes pass, each with its own query
 * parameters (a repeated one stays repeated). Every answer is read fresh (`no-store`).
 *
 * An app keeps its own route list and wires it in its `src/lib/scan-proxy.ts`:
 *
 * ```ts
 * import { createScanRouteProxyHandler } from '@bze/bze-ui-kit/server';
 * export const createScanProxyHandler = (options) => createScanRouteProxyHandler({...options, routes: ROUTES});
 * ```
 *
 * The proxies that cache answers or pass Scan's own headers on (staking, dao, communities) have
 * their own handlers.
 */

export type ScanProxyFetcher = (url: string, init: {signal: AbortSignal}) => Promise<Response>;

/** Path pattern (the part after `/api/scan/`) → the query parameters forwarded for it. */
export type ScanProxyRoute = [RegExp, string[]];

export interface ScanRouteProxyOptions {
    /** BZE Scan's base URL (no trailing slash needed). */
    baseUrl: string;
    routes: ScanProxyRoute[];
    fetcher?: ScanProxyFetcher;
    timeoutMs?: number;
}

const NO_STORE = "no-store";

const json = (body: string, status: number) =>
    new Response(body, {status, headers: {"Content-Type": "application/json", "Cache-Control": NO_STORE}});

export function createScanRouteProxyHandler(options: ScanRouteProxyOptions) {
    const baseUrl = options.baseUrl.replace(/\/+$/, "");
    const fetcher: ScanProxyFetcher = options.fetcher ?? ((url, init) => fetch(url, init));
    const timeoutMs = options.timeoutMs ?? 8_000;
    const routes = options.routes;

    const GET = async (req: Request, context: {params: Promise<{path: string[]}>}): Promise<Response> => {
        const path = (await context.params).path.join("/");
        const allowed = routes.find(([pattern]) => pattern.test(path))?.[1];
        if (!allowed) return json('{"error":"not found"}', 404);

        const incoming = new URL(req.url).searchParams;
        const query = new URLSearchParams();
        for (const key of allowed) {
            for (const value of incoming.getAll(key)) {
                if (value) query.append(key, value);
            }
        }
        const target = `${baseUrl}/api/v1/${path}${query.size ? `?${query}` : ""}`;

        let response: Response;
        let text: string;
        try {
            response = await fetcher(target, {signal: AbortSignal.timeout(timeoutMs)});
            text = await response.text();
        } catch (e) {
            console.error("[scan-proxy] error:", e);
            return json('{"error":"BZE Scan unavailable"}', 502);
        }
        if (!response.ok) {
            // 400 is Scan refusing the request (the probe's invalid member address): the app reads it.
            return json(text, response.status === 400 || response.status === 404 ? response.status : 502);
        }
        return json(text, 200);
    };

    return {GET};
}
