import { describe, it, expect } from "vitest";
import BigNumber from "bignumber.js";
import { buildSwapFeeLines, DEFAULT_MAX_SLIPPAGE } from "./swap_fee_summary";

const TOKEN = "factory/bze1owner/ctr";
const TICKERS: Record<string, string> = { ubze: "BZE", uusdc: "USDC", [TOKEN]: "CTR" };
const assets = { decimals: () => 6, ticker: (denom: string) => TICKERS[denom] ?? denom };
// Fees 0.62 CTR on 100 CTR sold, over three pools.
const route = {
    totalFees: new BigNumber("620000"),
    outputWithoutFees: new BigNumber("100000000"),
    feesPerHop: [new BigNumber(1), new BigNumber(2), new BigNumber(3)],
};
const base = { route, amountIn: new BigNumber("10000000"), payDenom: TOKEN, assets };
const text = (lines: ReturnType<typeof buildSwapFeeLines>, key: string) => lines.find((l) => l.key === key)?.text;

describe("DEFAULT_MAX_SLIPPAGE", () => {
    it("is 1%", () => expect(DEFAULT_MAX_SLIPPAGE).toBe(1));
});

describe("buildSwapFeeLines", () => {
    it("shows the swap fee in the pay token with the pool count", () => {
        expect(text(buildSwapFeeLines(base), "swap")).toBe("≈ 0.062 CTR (3 pools)");
    });

    it("leaves the pool count off a one-pool swap", () => {
        const lines = buildSwapFeeLines({ ...base, route: { ...route, feesPerHop: [new BigNumber(1)] } });
        expect(text(lines, "swap")).toBe("≈ 0.062 CTR");
    });

    it("shows the taker fee in the token it is paid in when the token can pay fees (buy or sell)", () => {
        const lines = buildSwapFeeLines({ ...base, takerFee: { denom: TOKEN, amount: "250000" } });
        expect(text(lines, "taker")).toBe("≈ 0.25 CTR");
    });

    it("shows the taker fee in BZE when the token cannot pay fees", () => {
        const lines = buildSwapFeeLines({ ...base, takerFee: { denom: "ubze", amount: "100000" } });
        expect(text(lines, "taker")).toBe("≈ 0.1 BZE");
    });

    it("shows the BZE fallback when the wallet lacks the token (the resolved fee is native)", () => {
        // useFeeEstimate resolves to the native fee when the wallet cannot cover the token amount.
        const lines = buildSwapFeeLines({ ...base, payDenom: "uusdc", takerFee: { denom: "ubze", amount: "100000" }, networkFee: { denom: "ubze", amount: "20000" } });
        expect(text(lines, "taker")).toBe("≈ 0.1 BZE");
        expect(text(lines, "network")).toBe("up to 0.02 BZE");
    });

    it("keeps each fee in its own token: swap in the sold token, taker and network apart", () => {
        const lines = buildSwapFeeLines({
            ...base, payDenom: "uusdc", takerFee: { denom: TOKEN, amount: "250000" }, networkFee: { denom: TOKEN, amount: "30000" },
        });
        expect(lines.map((l) => l.key)).toEqual(["swap", "taker", "network"]);
        expect(text(lines, "swap")).toContain("USDC");
        expect(text(lines, "taker")).toBe("≈ 0.25 CTR");
        expect(text(lines, "network")).toBe("up to 0.03 CTR");
    });

    it("leaves out rows that are not known yet", () => {
        expect(buildSwapFeeLines({ payDenom: TOKEN, assets })).toEqual([]);
    });
});
