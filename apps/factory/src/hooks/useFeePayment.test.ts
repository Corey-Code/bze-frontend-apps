import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import BigNumber from "bignumber.js";

// The ui-kit fee engine is replaced by fixed answers; canAffordTx (pure) stays real.
const { state } = vi.hoisted(() => ({
    state: {
        method: "native" as string | undefined,
        resolvedFee: undefined as { denom: string; amount: string } | undefined,
        balances: {} as Record<string, string>,
        gas: "0",
    },
}));

vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    const tickers: Record<string, string> = { ubze: "BZE", utok: "TOK" };
    return {
        ...actual,
        useGasFeeEstimate: () => ({
            denom: "ubze", amount: new BigNumber(state.gas), displayAmount: new BigNumber(state.gas).shiftedBy(-6),
            ticker: "BZE", estimate: undefined, isLoading: false,
        }),
        useFeeEstimate: () => ({
            method: state.method, resolvedFee: state.resolvedFee, isLoading: false, isPreferredSelected: false,
            preferredBalanceDisplay: new BigNumber(0),
        }),
        useBalances: () => ({ getBalanceByDenom: (d: string) => ({ denom: d, amount: new BigNumber(state.balances[d] ?? "0") }) }),
        useAssets: () => ({ denomTicker: (d: string) => tickers[d] ?? d, denomDecimals: () => 6 }),
    };
});

import { useFeePayment } from "./useFeePayment";

const FEE = { denom: "ubze", amount: "25000000000" }; // 25,000 BZE

beforeEach(() => {
    state.method = "native";
    state.resolvedFee = FEE;
    state.balances = { ubze: "30000000000" };
    state.gas = "0";
});

describe("useFeePayment", () => {
    it("has no short sentence when the wallet holds enough", () => {
        const { result } = renderHook(() => useFeePayment(FEE, "create-dao"));
        expect(result.current.canPayFee).toBe(true);
        expect(result.current.shortMessage).toBeUndefined();
    });

    it("says how much BZE is missing for the fee and the gas, without feeFirst", () => {
        state.method = "insufficient";
        state.balances = { ubze: "14928347000" };
        state.gas = "250000";
        const { result } = renderHook(() => useFeePayment(FEE, "create-dao"));
        expect(result.current.canPayFee).toBe(false);
        // 25,000 + 0.25 - 14,928.347
        expect(result.current.shortMessage).toBe("Not enough BZE: 10,071.903 BZE short.");
    });

    it("counts the other coins the form spends in the same denom", () => {
        state.method = "insufficient";
        state.balances = { ubze: "20000000000" };
        const { result } = renderHook(() => useFeePayment(FEE, undefined, [{ denom: "ubze", amount: "5200985000" }]));
        expect(result.current.shortMessage).toBe("Not enough BZE: 10,200.985 BZE short.");
    });

    it("names the fee denom first when several are short", () => {
        state.method = "insufficient";
        state.balances = { ubze: "24000000000", utok: "0" };
        const { result } = renderHook(() => useFeePayment(FEE, undefined, [{ denom: "utok", amount: "99000000000" }]));
        expect(result.current.shortMessage).toBe("Not enough BZE: 1,000 BZE short.");
    });

    it("uses the native fee while the fee token is not settled", () => {
        state.method = "insufficient";
        state.resolvedFee = undefined;
        state.balances = { ubze: "0" };
        const { result } = renderHook(() => useFeePayment(FEE));
        expect(result.current.shortMessage).toBe("Not enough BZE: 25,000 BZE short.");
    });

    it("never leaves the line blank: counts the native fee when the summed check names no denom", () => {
        // the fee token (TOK) covers what the check sums, yet the engine says insufficient
        state.method = "insufficient";
        state.resolvedFee = { denom: "utok", amount: "1000000" };
        state.balances = { ubze: "20000000000", utok: "5000000" };
        state.gas = "250000";
        const { result } = renderHook(() => useFeePayment(FEE, "create-dao"));
        expect(result.current.canPayFee).toBe(false);
        // 25,000 + 0.25 gas - 20,000
        expect(result.current.shortMessage).toBe("Not enough BZE: 5,000.25 BZE short.");
    });

    it("says just not enough when nothing positive can be counted", () => {
        state.method = "insufficient";
        state.balances = { ubze: "90000000000" };
        const { result } = renderHook(() => useFeePayment(FEE));
        expect(result.current.shortMessage).toBe("Not enough BZE.");
    });

    it("without feeFirst, a missing spend does not turn a payable fee into an insufficient one", () => {
        state.balances = { ubze: "30000000000", utok: "0" };
        const { result } = renderHook(() => useFeePayment(FEE, undefined, [{ denom: "utok", amount: "1000000" }]));
        expect(result.current.method).toBe("native");
        expect(result.current.canPayFee).toBe(true);
    });

    it("feeFirst: the summed check decides that the fee is not payable", () => {
        state.balances = { ubze: "30000000000", utok: "1000000" };
        const { result } = renderHook(() => useFeePayment(FEE, "create-pool", [{ denom: "utok", amount: "7000000" }], { feeFirst: true }));
        expect(result.current.method).toBe("insufficient");
        expect(result.current.shortMessage).toBe("Not enough TOK: 6 TOK short.");
    });
});
