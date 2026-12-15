import {GetBlockByHeightResponseSDKType} from "@bze/bzejs/cosmos/base/tendermint/v1beta1/query";
import {getFromLocalStorage, setInLocalStorage} from "../storage/storage";
import {getRestClient} from "./client";
import BigNumber from "bignumber.js";
import {BlockResults} from "../types/block";
import {getSettings} from "../storage/settings";
import {getExplorerBaseURL, isTestnetChain} from "../constants/chain";

type FailoverBlockTimes = {
    [key: string]: string;
};

/** Mainnet block times kept in the code: public nodes pruned these heights long ago. */
const FAILOVER_BLOCKTIMES: FailoverBlockTimes = {
    "9334084": "2023-12-07T14:30:55.034845214Z",
    "4423602": "2023-01-18T07:51:31.391193017Z",
    "4827583": "2023-02-14T03:34:27.791387761Z",
    "5149043": "2023-03-07T11:41:10.455072975Z",
    "10855457": "2024-03-17T19:41:34.031980836Z",
};

const BLOCK_KEY = 'tendermint:block:';
/** A block time read from BZE Scan (the node no longer had the block). */
const SCAN_BLOCK_TIME_KEY = 'scan:block_time:';
/** A height neither the node nor Scan has: not asked again until the mark expires. */
const MISSING_BLOCK_KEY = 'block:missing:';
const MISSING_BLOCK_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days — setInLocalStorage takes seconds

/** The node's answer for a height it pruned: it will never have that block again. */
const PRUNED_HEIGHT_PATTERN = /is not available, lowest height is/;

type NodeBlockRead =
    | { details: GetBlockByHeightResponseSDKType }
    | { details?: undefined; pruned: boolean };

/** True when the node answered that it pruned the height (not a network error, not a future height). */
const isPrunedHeightError = (e: unknown): boolean => {
    const data = (e as { response?: { data?: { message?: unknown } } } | null)?.response?.data;
    return PRUNED_HEIGHT_PATTERN.test(String(data?.message ?? ''));
}

const readCachedBlockDetails = (height: string): GetBlockByHeightResponseSDKType | undefined => {
    const localData = getFromLocalStorage(`${BLOCK_KEY}${height}`);
    if (null === localData) return undefined;
    try {
        return JSON.parse(localData) || undefined;
    } catch {
        return undefined;
    }
}

/** The block from the node (cached for good once read), or whether the node said it pruned it. */
async function readNodeBlock(height: string): Promise<NodeBlockRead> {
    const cached = readCachedBlockDetails(height);
    if (cached) return {details: cached};

    try {
        const client = await getRestClient();
        const response = await client.cosmos.base.tendermint.v1beta1.getBlockByHeight({height: BigInt(height)});
        setInLocalStorage(`${BLOCK_KEY}${height}`, JSON.stringify(response), 0);

        return {details: response};
    } catch (e) {
        console.error(e);
        return {pruned: isPrunedHeightError(e)};
    }
}

export async function getBlockDetailsByHeight(height: BigNumber): Promise<GetBlockByHeightResponseSDKType> {
    const read = await readNodeBlock(height.toFixed(0));

    return read.details ?? {};
}

type ScanBlockRead = { time: Date } | { time?: undefined; notIndexed: boolean };

/**
 * The block time from BZE Scan (GET /api/v1/blocks/:height), called by the browser directly. The
 * explorer's proxy sends CORS headers for any origin on every /api/v1/* answer, a 404 included, so
 * the browser can read it from any app. A network failure counts as "Scan unreachable".
 */
async function readScanBlockTime(height: string): Promise<ScanBlockRead> {
    try {
        const resp = await fetch(`${getExplorerBaseURL()}/api/v1/blocks/${height}`);
        if (!resp.ok) {
            return {notIndexed: resp.status === 404};
        }
        const body = await resp.json() as { time?: unknown };
        const time = typeof body?.time === 'string' ? new Date(body.time) : undefined;
        if (!time || isNaN(time.getTime())) {
            return {notIndexed: false};
        }

        return {time};
    } catch (e) {
        console.warn(`[block] Scan unreachable for block ${height}`, e);
        return {notIndexed: false};
    }
}

/**
 * The time of the block at `height`: from the node first, then from BZE Scan when the node doesn't
 * have it (a pruned node answers an error for old heights). Times are cached for good. A height
 * the node pruned and Scan answers 404 for is marked missing and not asked again for a while;
 * anything else (network errors, Scan errors, a height not reached yet) is asked again next time.
 * On mainnet a height with a built-in time (`FAILOVER_BLOCKTIMES`) is answered from it at once: the
 * time of a block never changes, so nobody is asked. A testnet has other blocks at those heights,
 * so there the node is still asked first.
 */
export async function getBlockTimeByHeight(height: BigNumber): Promise<Date | undefined> {
    const key = height.toFixed(0);
    const failover = key in FAILOVER_BLOCKTIMES ? new Date(FAILOVER_BLOCKTIMES[key]) : undefined;
    if (failover && !isTestnetChain()) {
        return failover;
    }

    const cachedScanTime = getFromLocalStorage(`${SCAN_BLOCK_TIME_KEY}${key}`);
    if (null !== cachedScanTime) {
        return new Date(cachedScanTime);
    }
    if (null !== getFromLocalStorage(`${MISSING_BLOCK_KEY}${key}`)) {
        return failover;
    }

    const node = await readNodeBlock(key);
    if (node.details?.block_id !== undefined) {
        // The node's JSON (fresh or cached) carries the time as an ISO string.
        const time = node.details.block?.header?.time;
        return time ? new Date(time) : undefined;
    }
    if (failover) {
        return failover;
    }

    const scan = await readScanBlockTime(key);
    if (scan.time) {
        setInLocalStorage(`${SCAN_BLOCK_TIME_KEY}${key}`, scan.time.toISOString(), 0);
        return scan.time;
    }
    if (scan.notIndexed && 'pruned' in node && node.pruned) {
        setInLocalStorage(`${MISSING_BLOCK_KEY}${key}`, '1', MISSING_BLOCK_TTL_SECONDS);
    }

    return undefined;
}

/** The HTTP base of a CometBFT RPC endpoint saved as ws(s)://, without trailing slashes. */
function rpcHttpUrl(endpoint: string): string {
    return endpoint.trim().replace(/^ws(s?):\/\//i, 'http$1://').replace(/\/+$/, '');
}

/** CometBFT's answer for a height it has not committed yet: the block is simply not there yet. */
const FUTURE_HEIGHT_PATTERN = /must be less than or equal to the current blockchain height/;

/**
 * The block's results, or `undefined` while the node has not processed `height` yet. Throws when
 * the node can't be read (network error, any other error answer), so callers can tell
 * "not there yet" from "can't read the chain".
 */
export async function getBlockResults(height: number): Promise<BlockResults | undefined> {
    const settings = getSettings();
    const url = `${rpcHttpUrl(settings.endpoints.rpcEndpoint)}/block_results?height=${height}`;

    // A plain GET (no Content-Type) needs no CORS preflight.
    const response = await fetch(url);
    let body: (BlockResults & { error?: { data?: unknown; message?: unknown } }) | undefined;
    try {
        body = await response.json();
    } catch {
        body = undefined;
    }

    const error = body?.error;
    if (error && FUTURE_HEIGHT_PATTERN.test(String(error.data ?? error.message ?? ''))) {
        return undefined;
    }
    if (!response.ok || error || !body) {
        throw new Error(`block_results at ${height}: HTTP ${response.status}${error ? ` ${String(error.data ?? error.message ?? '')}` : ''}`);
    }

    return body;
}
