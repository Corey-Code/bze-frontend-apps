import { describe, it, expect } from "vitest";
import type { SwapHistory } from "@bze/bze-ui-kit";
import { joinSwapsByTx } from "./swap-history";

const HASH = "8F3A0C2E5B7D9146A1C3E5F7092B4D6F8A1C3E5F7092B4D6F8A1C3E5F7092B4D";
const OTHER_HASH = "1B2C3D4E5F60718293A4B5C6D7E8F90112233445566778899AABBCCDDEEFF00";

/** One aggregator row; `extra` may add `tx_hash` (left out: the key is absent, as Scan sends it). */
function row(orderId: number, orderType: "buy" | "sell", base: string, quote: string, baseVolume: string, quoteVolume: string, extra: Partial<SwapHistory> = {}): SwapHistory {
    return {
        order_id: orderId,
        price: "1",
        base_volume: baseVolume,
        quote_volume: quoteVolume,
        executed_at: "1765000000000",
        order_type: orderType,
        maker: "",
        taker: "bze1trader",
        pool_id: `${base}_${quote}`,
        base,
        quote,
        ...extra,
    };
}

// 1 CTR → 0.5 BZE (sell on CTR/BZE), then 0.5 BZE → 130.742 VDL (buy on VDL/BZE).
const ctrToBze = (extra: Partial<SwapHistory> = {}) => row(41, "sell", "uctr", "ubze", "1", "0.5", extra);
const bzeToVdl = (extra: Partial<SwapHistory> = {}) => row(42, "buy", "uvdl", "ubze", "130.742", "0.5", extra);

describe("joinSwapsByTx", () => {
    it("joins the rows of one transaction into one swap, first input to last output", () => {
        // Newest first, as Scan sends it: the last hop comes first.
        const joined = joinSwapsByTx([bzeToVdl({ tx_hash: HASH }), ctrToBze({ tx_hash: HASH })]);

        expect(joined).toEqual([{
            key: HASH,
            executedAt: "1765000000000",
            paidDenom: "uctr",
            paidAmount: "1",
            gotDenom: "uvdl",
            gotAmount: "130.742",
            pools: [{ base: "uctr", quote: "ubze" }, { base: "uvdl", quote: "ubze" }],
        }]);
    });

    it("keeps different transactions apart and in the list's order", () => {
        const single = row(50, "sell", "ubze", "uusdc", "100", "0.02", { tx_hash: OTHER_HASH });
        const joined = joinSwapsByTx([single, bzeToVdl({ tx_hash: HASH }), ctrToBze({ tx_hash: HASH })]);

        expect(joined.map((swap) => swap.key)).toEqual([OTHER_HASH, HASH]);
        expect(joined[0]).toMatchObject({ paidDenom: "ubze", paidAmount: "100", gotDenom: "uusdc", gotAmount: "0.02" });
    });

    it("never joins rows without a hash, even when they share a block", () => {
        const joined = joinSwapsByTx([bzeToVdl(), ctrToBze()]);

        expect(joined).toHaveLength(2);
        expect(joined[0]).toMatchObject({ paidDenom: "ubze", paidAmount: "0.5", gotDenom: "uvdl", gotAmount: "130.742" });
        expect(joined[1]).toMatchObject({ paidDenom: "uctr", paidAmount: "1", gotDenom: "ubze", gotAmount: "0.5" });
        expect(new Set(joined.map((swap) => swap.key)).size).toBe(2);
    });

    it("never joins rows with an empty hash", () => {
        const joined = joinSwapsByTx([bzeToVdl({ tx_hash: "" }), ctrToBze({ tx_hash: "" })]);

        expect(joined).toHaveLength(2);
        expect(joined.map((swap) => swap.pools.length)).toEqual([1, 1]);
    });

    it("keeps a block-level row (no hash) apart from a transaction's rows", () => {
        const blockLevel = row(43, "sell", "uctr", "ubze", "2", "1");
        const joined = joinSwapsByTx([bzeToVdl({ tx_hash: HASH }), blockLevel, ctrToBze({ tx_hash: HASH })]);

        expect(joined).toHaveLength(2);
        expect(joined[0]).toMatchObject({ key: HASH, paidDenom: "uctr", gotDenom: "uvdl" });
        expect(joined[1]).toMatchObject({ paidDenom: "uctr", paidAmount: "2", gotDenom: "ubze", gotAmount: "1" });
    });

    it("shows a one-pool swap as it is", () => {
        const joined = joinSwapsByTx([row(7, "buy", "ubze", "uusdc", "100", "0.02", { tx_hash: HASH })]);

        expect(joined).toEqual([expect.objectContaining({ paidDenom: "uusdc", paidAmount: "0.02", gotDenom: "ubze", gotAmount: "100" })]);
    });
});
