import type { SwapHistory } from "@bze/bze-ui-kit";

// Pure logic for "Your Recent Swaps": the aggregator returns one row per pool a swap went
// through, so a swap over several pools arrives as several rows sharing one transaction hash.

/** One swap as the user made it: what they paid, what they got, and the pools it crossed in order. */
export interface JoinedSwap {
    /** Unique within the list: the transaction hash, or the row's trade id and position. */
    key: string;
    /** The aggregator's executed_at (unix milliseconds, as text). */
    executedAt: string;
    paidDenom: string;
    /** Display units, as the aggregator sends them. */
    paidAmount: string | number;
    gotDenom: string;
    gotAmount: string | number;
    /** The pools the swap went through, first hop first. */
    pools: { base: string; quote: string }[];
}

/** What one row (one pool) took in and gave out: a sell pays the base, a buy pays the quote. */
const sides = (row: SwapHistory) => {
    const isSell = row.order_type === "sell";
    return {
        paidDenom: isSell ? row.base : row.quote,
        paidAmount: isSell ? row.base_volume : row.quote_volume,
        gotDenom: isSell ? row.quote : row.base,
        gotAmount: isSell ? row.quote_volume : row.base_volume,
    };
};

/** A usable transaction hash: a non-empty string. A missing or empty hash never joins rows. */
const txHashOf = (row: SwapHistory): string | undefined =>
    typeof row.tx_hash === "string" && row.tx_hash !== "" ? row.tx_hash : undefined;

/**
 * The history as swaps: rows sharing a transaction hash become one entry, from the first hop's
 * input to the last hop's output ("1 CTR → 130.742 VDL"). Rows without a hash stay one entry
 * each. Entries keep the list's order (newest first), each joined swap where its first row was.
 */
export function joinSwapsByTx(history: readonly SwapHistory[]): JoinedSwap[] {
    // Each entry is the rows it is built from; a hash maps to its entry so later rows join it.
    const entries: { key: string; rows: SwapHistory[] }[] = [];
    const byHash = new Map<string, SwapHistory[]>();

    history.forEach((row, index) => {
        const hash = txHashOf(row);
        if (hash === undefined) {
            entries.push({ key: `${row.order_id}-${index}`, rows: [row] });
            return;
        }

        const rows = byHash.get(hash);
        if (rows) {
            rows.push(row);
            return;
        }

        const newRows = [row];
        byHash.set(hash, newRows);
        entries.push({ key: hash, rows: newRows });
    });

    return entries.map(({ key, rows }) => {
        // The list is newest first (the last hop first): the trade ids give the hop order.
        const hops = [...rows].sort((a, b) => Number(a.order_id) - Number(b.order_id));
        const first = sides(hops[0]);
        const last = sides(hops[hops.length - 1]);

        return {
            key,
            executedAt: hops[0].executed_at,
            paidDenom: first.paidDenom,
            paidAmount: first.paidAmount,
            gotDenom: last.gotDenom,
            gotAmount: last.gotAmount,
            pools: hops.map((hop) => ({ base: hop.base, quote: hop.quote })),
        };
    });
}
