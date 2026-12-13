import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import BigNumber from "bignumber.js";

const { blockTimeMock, usdPerCoin, context } = vi.hoisted(() => ({
    blockTimeMock: vi.fn(),
    // USD per whole coin; 0 until prices "arrive".
    usdPerCoin: { current: 0 },
    context: {
        burnHistory: [] as { burned: string; height: string }[],
        isLoading: false,
    },
}));

vi.mock("./useBurnerContext", () => ({ useBurnerContext: () => context }));
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        getBlockTimeByHeight: blockTimeMock,
        useAssets: () => ({ denomDecimals: () => 6, isLoading: false }),
        // A new function each render, like the real hook when prices change.
        useAssetsValue: () => ({
            totalUsdValue: (items: { amount: BigNumber }[]) =>
                items.reduce((t, i) => t.plus(i.amount.multipliedBy(usdPerCoin.current)), new BigNumber(0)),
            isLoading: usdPerCoin.current === 0,
        }),
    };
});

import { useBurningHistory } from "./useBurningHistory";

const BURNS = [
    { burned: "1000000ubze,2000000ibc/ABC", height: "300" },
    { burned: "5000000ibc/ABC", height: "200" },
    { burned: "3000000ubze", height: "100" },
];

beforeEach(() => {
    usdPerCoin.current = 0;
    context.burnHistory = BURNS;
    context.isLoading = false;
    blockTimeMock.mockReset();
    blockTimeMock.mockImplementation(async (height: BigNumber) => new Date(Date.UTC(2026, 0, height.toNumber() / 100)));
});

describe("useBurningHistory", () => {
    it("lists every burned coin, newest first", async () => {
        const { result } = renderHook(() => useBurningHistory());
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        expect(result.current.burnHistory.map(b => [b.denom, b.amount.toString(), b.blockHeight])).toEqual([
            ["ubze", "1", "300"],
            ["ibc/ABC", "2", "300"],
            ["ibc/ABC", "5", "200"],
            ["ubze", "3", "100"],
        ]);
        expect(blockTimeMock).toHaveBeenCalledTimes(3);
    });

    it("filters by coin before looking up any block time", async () => {
        const { result } = renderHook(() => useBurningHistory("ubze"));
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        expect(result.current.burnHistory.map(b => b.blockHeight)).toEqual(["300", "100"]);
        const looked = blockTimeMock.mock.calls.map(([h]) => (h as BigNumber).toFixed(0)).sort();
        expect(looked).toEqual(["100", "300"]);
    });

    it("adds USD values when prices arrive without looking up block times again", async () => {
        const { result, rerender } = renderHook(() => useBurningHistory());
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.burnHistory[0].usdValue.isZero()).toBe(true);
        const lookups = blockTimeMock.mock.calls.length;

        usdPerCoin.current = 2;
        rerender();

        expect(result.current.burnHistory[0].usdValue.toString()).toBe("2");
        expect(result.current.burnHistory[3].usdValue.toString()).toBe("6");
        // Give a stray refetch the chance to start.
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(blockTimeMock).toHaveBeenCalledTimes(lookups);
    });

    it("shows a dash, not unknown, for a burn whose block time can't be found", async () => {
        blockTimeMock.mockImplementation(async (height: BigNumber) =>
            height.toFixed(0) === "100" ? undefined : new Date(Date.UTC(2026, 0, 1)));
        const { result } = renderHook(() => useBurningHistory());
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        const old = result.current.burnHistory.find(b => b.blockHeight === "100");
        expect(old?.timestamp).toBe("—");
        expect(old?.date).toBeUndefined();
        expect(result.current.burnHistory.find(b => b.blockHeight === "300")?.timestamp).not.toBe("—");
        expect(result.current.burnHistory.some(b => b.timestamp === "unknown")).toBe(false);
    });
});
