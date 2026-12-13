import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, render} from "@testing-library/react";

// The chain feed never reports "live", so the wrapper polls; the app's context refreshers are spies.
vi.mock("@interchain-kit/react", () => ({useChain: () => ({address: undefined})}));
vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...(await importActual<typeof import("@bze/bze-ui-kit")>()),
    useWalletHealthCheck: () => {},
    useTabResume: () => {},
    getSettings: () => ({endpoints: {rpcEndpoint: "wss://rpc.example"}}),
    getChainFeed: () => ({subscribe: () => () => {}, onStatus: () => () => {}}),
}));
vi.mock("@/hooks/useDaoContext", () => {
    const refreshers = {
        updateBalances: () => {}, updateMarketsData: () => {}, updateConnectionType: () => {},
        updateAssets: () => {}, updateEpochs: () => {},
    };
    return {useDaoContext: () => refreshers};
});

import {AddressWatchProvider, createAddressWatchRegistry} from "@/contexts/address-watch";
import {BlockchainListenerWrapper} from "./blockchain-listener-wrapper";

const DAO = "bze1daoaddressxxxxxxxxxxxxxxxxxxxxxxxxxxxx";

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("BlockchainListenerWrapper while the feed is not live", () => {
    it("each polling tick re-reads the watched accounts (a DAO's treasury) with the wallet", () => {
        const registry = createAddressWatchRegistry();
        const onMove = vi.fn();
        registry.watch(DAO, onMove);
        render(<AddressWatchProvider registry={registry}><BlockchainListenerWrapper /></AddressWatchProvider>);

        expect(onMove).not.toHaveBeenCalled();
        act(() => { vi.advanceTimersByTime(10_000); });
        expect(onMove).toHaveBeenCalledTimes(1);
        act(() => { vi.advanceTimersByTime(10_000); });
        expect(onMove).toHaveBeenCalledTimes(2);
    });
});
