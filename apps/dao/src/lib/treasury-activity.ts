import type {DaoCoin} from '@bze/bze-ui-kit';
import {ScanUnavailableError, type ScanGetter} from './dao-scan';
import {daoTabHref} from './dao-tabs';
import {createPagingMemory, readScanPage, type PagedPage, type PagePosition, type ScanPageAt} from './paged-list';
import {parsePageParam} from './pagination';
import type {ScanLabel} from './dao-types';
import {truncateAddress} from '@bze/bze-ui-kit';

// The DAO page's Treasury tab: the money that moved in and out of the DAO's account, from BZE Scan's
// `/accounts/{address}/activity` (one row per transaction or block that touched it), paged with `total`,
// filtered by kind, token and "money in only". Scan is the only source.

/** Scan's activity categories, in its spelling (the `category` filter). */
export const ACTIVITY_CATEGORIES = ['sent', 'received', 'staking', 'dex', 'governance', 'tokens', 'rewards', 'burner', 'cross_chain', 'other'] as const;

export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];

const CATEGORY_WORDS: Record<ActivityCategory, string> = {
    sent: 'Sent',
    received: 'Received',
    staking: 'Staking',
    dex: 'DEX trade',
    governance: 'Governance',
    tokens: 'Tokens',
    rewards: 'Rewards',
    burner: 'Burner',
    cross_chain: 'Cross-chain transfer',
    other: 'Other',
};

/** A category in words; an unknown one is "Other". */
export const categoryWord = (category: string): string => CATEGORY_WORDS[category as ActivityCategory] ?? CATEGORY_WORDS.other;

/** A balance change of an activity row (Scan adds the denom's display data when it knows it). */
export interface ScanActivityBalance {
    denom: string;
    /** Signed base units: negative when the money left the account. */
    amount: string;
    symbol?: string | null;
    exponent?: number | null;
}

/** An item of GET /api/v1/accounts/{address}/activity. */
export interface ScanActivity {
    time: string;
    height: number;
    /** The transaction's position in its block; -1 for a block's own row. */
    tx_index: number;
    /** Null for a block's own row. */
    tx_hash: string | null;
    kind: string;
    category: string;
    is_signer: boolean;
    success: boolean;
    counterparty: {address: string; label: ScanLabel | null; moniker: string | null} | null;
    /** The net balance change per denom, the fee included. */
    deltas: ScanActivityBalance[];
    msg_types: string[];
}

export interface ScanActivityList {
    items: ScanActivity[];
    next_cursor: string | null;
    /** Only with `page`. */
    total?: number | null;
}

/** The Treasury tab's filters; the empty ones are left out of the request. */
export interface TreasuryFilters {
    category: ActivityCategory | null;
    denom: string | null;
    /** Only the transfers that paid the DAO. */
    incoming: boolean;
}

export const NO_FILTERS: TreasuryFilters = {category: null, denom: null, incoming: false};

/** Scan's activity of an account. */
export interface TreasuryScan {
    activity(address: string, at: ScanPageAt, limit: number, filters: TreasuryFilters): Promise<ScanActivityList>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function createTreasuryScan(get: ScanGetter): TreasuryScan {
    return {
        async activity(address, at, limit, filters) {
            const query: [string, string][] = [];
            if (filters.category) query.push(['category', filters.category]);
            if (filters.denom) query.push(['denom', filters.denom]);
            if (filters.incoming) query.push(['incoming', 'true']);
            if ('page' in at) query.push(['page', String(at.page)]);
            else if (at.cursor) query.push(['cursor', at.cursor]);
            query.push(['limit', String(limit)]);

            let answer;
            try {
                answer = await get(`accounts/${encodeURIComponent(address)}/activity`, query);
            } catch (e) {
                throw new ScanUnavailableError(e instanceof Error ? e.message : 'BZE Scan is unreachable');
            }
            const body = answer.body;
            if (answer.status !== 200 || !isObject(body) || !Array.isArray(body.items)) throw new ScanUnavailableError(`BZE Scan answered HTTP ${answer.status}`);
            return {
                items: body.items as ScanActivity[],
                next_cursor: typeof body.next_cursor === 'string' && body.next_cursor ? body.next_cursor : null,
                total: typeof body.total === 'number' && Number.isInteger(body.total) && body.total >= 0 ? body.total : null,
            };
        },
    };
}

export const TREASURY_PAGE = 20;

export type TreasuryPage = PagedPage<ScanActivity, 'scan'>;

// Scan clients whose activity answered a `page` request without a total.
const treasuryPaging = createPagingMemory();

/** One page of the DAO account's activity, newest first: numbered with Scan's `total`, else by cursor. Throws when Scan does not answer. */
export async function loadTreasuryPage(scan: TreasuryScan, address: string, filters: TreasuryFilters, position: PagePosition<'scan'>): Promise<TreasuryPage> {
    const read = await readScanPage(treasuryPaging, scan, position, (at) => scan.activity(address, at, TREASURY_PAGE, filters));
    const items = read.answer.items;
    return {state: 'ok', items, returned: items.length, source: 'scan', mode: read.mode, total: read.total, next: read.next};
}

/** The Treasury tab's view as the URL carries it, next to `tab=treasury`. */
export interface TreasuryQuery extends TreasuryFilters {
    /** 1-based; 1 when the URL has none or an unusable one. */
    page: number;
}

const DENOM = /^[a-zA-Z][a-zA-Z0-9/:._-]{2,127}$/;

/** Reads `?category=`, `?denom=`, `?incoming=1` and `?page=`; anything unknown or malformed is left out. */
export function parseTreasuryQuery(search: string | URLSearchParams): TreasuryQuery {
    const params = typeof search === 'string' ? new URLSearchParams(search) : search;
    const category = params.get('category');
    const denom = params.get('denom');
    return {
        category: ACTIVITY_CATEGORIES.includes(category as ActivityCategory) ? (category as ActivityCategory) : null,
        denom: denom && DENOM.test(denom) ? denom : null,
        incoming: params.get('incoming') === '1',
        page: parsePageParam(params.get('page')),
    };
}

/** `/dao/<id>?tab=treasury&category=sent&denom=ubze&incoming=1&page=2`; empty filters and page 1 are left out. */
export function treasuryHref(daoId: string, query: TreasuryQuery): string {
    const params = new URLSearchParams();
    if (query.category) params.set('category', query.category);
    if (query.denom) params.set('denom', query.denom);
    if (query.incoming) params.set('incoming', '1');
    if (query.page > 1) params.set('page', String(query.page));
    const extra = params.toString();
    return `${daoTabHref(daoId, 'treasury')}${extra ? `&${extra}` : ''}`;
}

export interface ActivityAmount {
    /** "+3 BZE", "−1.5 HONEY". */
    text: string;
    direction: 'in' | 'out';
}

export interface DescribedActivity {
    title: string;
    amounts: ActivityAmount[];
    /** The transaction failed: only its fee, if any, moved. */
    failed: boolean;
}

export interface ActivityContext {
    formatCoin: (coin: DaoCoin) => string;
    /** A name for an address the page knows, when Scan gives none. */
    nameOf?: (address: string) => string | undefined;
}

/** One activity row in words: what kind of move, with whom, and what it did to the treasury's balances. */
export function describeActivity(row: Pick<ScanActivity, 'category' | 'counterparty' | 'deltas' | 'success'>, ctx: ActivityContext): DescribedActivity {
    const cp = row.counterparty;
    const who = cp ? cp.label?.name || cp.moniker || ctx.nameOf?.(cp.address) || truncateAddress(cp.address) : null;
    const word = categoryWord(row.category);
    const title = who && row.category === 'received' ? `Received from ${who}`
        : who && row.category === 'sent' ? `Sent to ${who}`
            : who ? `${word} · ${who}` : word;
    const amounts = (Array.isArray(row.deltas) ? row.deltas : []).flatMap((delta): ActivityAmount[] => {
        const raw = typeof delta.amount === 'string' ? delta.amount.trim() : '';
        const out = raw.startsWith('-');
        const abs = out ? raw.slice(1) : raw.replace(/^\+/, '');
        if (!/^\d+$/.test(abs) || !/[1-9]/.test(abs)) return [];
        return [{text: `${out ? '−' : '+'}${ctx.formatCoin({denom: delta.denom, amount: abs})}`, direction: out ? 'out' : 'in'}];
    });
    return {title, amounts, failed: row.success === false};
}
