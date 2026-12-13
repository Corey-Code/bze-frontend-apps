import {beforeEach, describe, expect, it, vi} from "vitest";
import {renderHook, waitFor} from "@testing-library/react";
import BigNumber from "bignumber.js";
import {forbidNetwork} from "@bze/vitest-preset/no-network";

const T = "factory/bze1owner/upage";
const OTHER = "factory/bze1owner/uother";

// Block times, assets, prices and the burner history are mocked; the hook's own filtering and sharing are real.
const getBlockTimeByHeight = vi.fn();
let prices = {totalUsdValue: (coins: { amount: BigNumber }[]) => coins[0].amount.multipliedBy(2)};
vi.mock("@bze/bze-ui-kit", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@bze/bze-ui-kit")>()),
    getBlockTimeByHeight: (height: BigNumber) => getBlockTimeByHeight(height),
    useAssets: () => ({denomDecimals: () => 6, isLoading: false}),
    useAssetsValue: () => ({...prices, isLoading: false}),
}));

let context: { burnHistory: { burned: string; height: string }[]; isLoading: boolean };
vi.mock("./useCommunitiesContext", () => ({
    useCommunitiesContext: () => context,
}));

import {useBurningHistory} from "./useBurningHistory";

forbidNetwork();

const lookedUp = () => getBlockTimeByHeight.mock.calls.map(([height]) => (height as BigNumber).toFixed(0));

beforeEach(() => {
    vi.clearAllMocks();
    getBlockTimeByHeight.mockImplementation(async (height: BigNumber) => new Date(Date.UTC(2025, 0, height.toNumber())));
    prices = {totalUsdValue: (coins) => coins[0].amount.multipliedBy(2)};
    // A fresh list per test: the hook shares loads per list.
    context = {
        isLoading: false,
        burnHistory: [
            {burned: `5000000${T}`, height: "30"},
            {burned: `7000000${OTHER}`, height: "20"},
            {burned: `1000000ubze,2000000${T}`, height: "10"},
            {burned: `0${T},3000000${OTHER}`, height: "5"},
        ],
    };
});

describe("useBurningHistory", () => {
    it("looks up block times only for the token's own burns, newest first", async () => {
        const {result} = renderHook(() => useBurningHistory(T));

        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.burnHistory.map((burn) => [burn.blockHeight, burn.amount.toString()]))
            .toEqual([["30", "5"], ["10", "2"]]);
        expect(lookedUp().sort()).toEqual(["10", "30"]);
    });

    it("loads once for every component of the page, and prices never trigger a new lookup", async () => {
        const keyNumbers = renderHook(() => useBurningHistory(T));
        const burnSection = renderHook(() => useBurningHistory(T));

        await waitFor(() => expect(keyNumbers.result.current.isLoading).toBe(false));
        await waitFor(() => expect(burnSection.result.current.isLoading).toBe(false));
        expect(getBlockTimeByHeight).toHaveBeenCalledTimes(2);

        // Prices arrive: USD follows, the lookups don't run again.
        prices = {totalUsdValue: (coins) => coins[0].amount.multipliedBy(3)};
        keyNumbers.rerender();
        burnSection.rerender();

        expect(burnSection.result.current.burnHistory[0].usdValue.toString()).toBe("15");
        expect(getBlockTimeByHeight).toHaveBeenCalledTimes(2);
    });

    it("says 'unknown' for a burn whose block time can't be read", async () => {
        getBlockTimeByHeight.mockResolvedValue(undefined);
        const {result} = renderHook(() => useBurningHistory(T));

        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.burnHistory.map((burn) => burn.timestamp)).toEqual(["unknown", "unknown"]);
    });

    it("loads again when the context brings a new burn list", async () => {
        const {result, rerender} = renderHook(() => useBurningHistory(T));
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(getBlockTimeByHeight).toHaveBeenCalledTimes(2);

        // A burn happened: the burner history is read again.
        context = {isLoading: false, burnHistory: [{burned: `4000000${T}`, height: "40"}, ...context.burnHistory]};
        rerender();

        await waitFor(() => expect(result.current.burnHistory.map((burn) => burn.blockHeight)).toEqual(["40", "30", "10"]));
        expect(lookedUp()).toContain("40");
    });

    it("drops a failed load, so the next page mount tries again", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        getBlockTimeByHeight.mockRejectedValueOnce(new Error("boom"));
        const first = renderHook(() => useBurningHistory(T));
        await waitFor(() => expect(error).toHaveBeenCalled());
        expect(first.result.current.isLoading).toBe(true);
        first.unmount();

        const second = renderHook(() => useBurningHistory(T));
        await waitFor(() => expect(second.result.current.isLoading).toBe(false));
        expect(second.result.current.burnHistory.map((burn) => burn.blockHeight)).toEqual(["30", "10"]);
        error.mockRestore();
    });
});
