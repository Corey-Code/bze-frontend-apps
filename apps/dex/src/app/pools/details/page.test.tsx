import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ChakraProvider } from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import type { StakingRewardSDKType } from "@bze/bzejs/bze/rewards/store";
import { createHiveGlowSystem } from "@bze/bze-ui-kit";

// The page's data hooks are faked; the DAO notice is the real one, fed by a stubbed fetch that
// stands in for BZE Scan behind the app's /api/scan proxy.
const LP = "factory/bze1pool/lp1";
const ASSETS: Record<string, { ticker: string; decimals: number }> = {
    ubze: { ticker: "BZE", decimals: 6 }, uusdc: { ticker: "USDC", decimals: 6 }, [LP]: { ticker: "LP", decimals: 6 },
};

// The Remove tab's slider measures its thumb with ResizeObserver, which jsdom lacks.
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

let rewardsMap: Map<string, StakingRewardSDKType>;
let addressData: { active: Map<string, unknown>; unlocking: Map<string, unknown[]> } | undefined;
// Whether the pool id in the link names a pool; isLoadingData = the first load of the lists,
// isLoading = that or a wallet's balances loading (the assets context's two flags).
let poolLookup: { found: boolean; isLoadingData: boolean; isLoading: boolean };
// LP shares in base units (12 decimals), USD per whole coin by denom (none until prices arrive),
// and the transaction outcome.
let userShares: BigNumber;
let usdPrices: Record<string, number>;
let txResult: boolean;
const txMock = vi.fn<(msgs: { value: Record<string, string> }[]) => Promise<boolean>>(async () => txResult);

vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: "bze1test" }) }));
vi.mock("@/hooks/useNavigation", () => ({ useNavigationWithParams: () => ({ toPoolsPage: vi.fn(), idParam: "1" }) }));
vi.mock("@/hooks/useRewardsStakingData", () => ({
    useRewardsStakingData: () => ({ rewardsMap, addressData, reload: vi.fn() }),
}));
vi.mock("@/hooks/useLockedLiquidity", () => ({
    useLockedLiquidity: () => ({ lockedForeverAmount: "0", lockedForeverUsdValue: null, isLoading: false }),
}));
vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...(await importActual<typeof import("@bze/bze-ui-kit")>()),
    useAssetsContext: () => ({ isLoadingData: poolLookup.isLoadingData, isLoading: poolLookup.isLoading }),
    useLiquidityPool: () => ({
        pool: poolLookup.found ? { id: "1", base: "ubze", quote: "uusdc", lp_denom: LP, fee: "0.003", fee_dest: {}, reserve_base: "1000000", reserve_quote: "1000000" } : undefined,
        poolData: undefined,
        userShares,
        userSharesPercentage: "1",
        userReserveBase: new BigNumber(1),
        userReserveQuote: new BigNumber(1),
        // Both sides have 6 decimals and the pool is 1:1.
        calculateOppositeAmount: (amount: string | BigNumber) => new BigNumber(amount),
        calculateSharesFromAmounts: () => new BigNumber(1_000_000_000_000),
    }),
    useAsset: (denom: string) => ({ asset: ASSETS[denom] && { denom, ...ASSETS[denom] }, isLoading: false }),
    useAssets: () => ({ denomTicker: (d: string) => ASSETS[d]?.ticker ?? d, denomDecimals: () => 6, isLoading: false }),
    // A new totalUsdValue each render, like the real hook when a price changes.
    useAssetPrice: (denom: string) => ({
        price: new BigNumber(0),
        isUSDC: denom === "uusdc",
        totalUsdValue: (amount: BigNumber) => amount.multipliedBy(usdPrices[denom] ?? 0),
        isLoading: false,
    }),
    useAssetsValue: () => ({ totalUsdValue: () => new BigNumber(0) }),
    usePausedMessages: () => ({ paused: [], isPaused: false }),
    useHaltedDenoms: () => ({ isDenomHalted: () => false, isPoolHalted: () => false }),
    useBalance: (denom: string) => ({ balance: { denom, amount: new BigNumber(1_000_000_000) } }),
    useBZETx: () => ({ tx: txMock, progressTrack: "" }),
    useToast: () => ({ toast: { error: vi.fn(), success: vi.fn() } }),
    useMaxSpendable: () => ({ amount: new BigNumber(0), balance: new BigNumber(0), inputValue: "0", isLoading: false }),
    useCanAffordTx: () => ({ canAfford: true, message: "", isLoading: false }),
}));

import PoolDetailsPage from "./page";

const reward = (id: string): StakingRewardSDKType => ({
    reward_id: id, staking_denom: LP, prize_denom: "ubze", prize_amount: "1000000", staked_amount: "100000000",
    min_stake: "1000000", lock: 7, duration: 30, payouts: 1, distributed_stake: "0",
}) as unknown as StakingRewardSDKType;

const NOTICE = "dao-source-notice";
// The shared reader keeps an answer a minute per source, so each test uses a reward of its own.
let counter = 100;
let rewardId: string;
let scan: { daos: unknown; proposals: unknown; sources: string[]; proposalCalls: number };
const realFetch = globalThis.fetch;
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

beforeEach(() => {
    poolLookup = { found: true, isLoadingData: false, isLoading: false };
    rewardId = String(++counter);
    rewardsMap = new Map([[rewardId, reward(rewardId)]]);
    addressData = undefined;
    userShares = new BigNumber(50_000_000);
    usdPrices = {};
    txResult = true;
    txMock.mockClear();
    scan = { daos: { items: [], next_cursor: null }, proposals: { items: [], next_cursor: null }, sources: [], proposalCalls: 0 };
    globalThis.fetch = (vi.fn(async (url: string) => {
        const u = new URL(url, "http://dex.test");
        if (u.searchParams.has("member")) return new Response("{}", { status: 400 });
        if (u.pathname.endsWith("/daos")) {
            scan.sources.push(u.searchParams.get("source") ?? "");
            return new Response(JSON.stringify(scan.daos), { status: 200 });
        }
        scan.proposalCalls++;
        return new Response(JSON.stringify(scan.proposals), { status: 200 });
    })) as unknown as typeof fetch;
});
afterEach(() => {
    cleanup();
    globalThis.fetch = realFetch;
});

const withOpenProposals = (n: number) => {
    scan.daos = { items: [{ id: 3, name: "Club", type: "stake" }], next_cursor: null };
    scan.proposals = { items: Array.from({ length: n }, (_, i) => ({ id: 10 + i, dao_id: 3, title: `P${i}`, status: "voting" })), next_cursor: null };
};
const lockedStake = () => {
    addressData = {
        active: new Map([[rewardId, { address: "bze1test", reward_id: rewardId, amount: "20000000", joined_at: "0.1" }]]),
        unlocking: new Map(),
    };
};
const renderPage = () => render(<PoolDetailsPage />, { wrapper: ({ children }) => <ChakraProvider value={createHiveGlowSystem("dex")}>{children}</ChakraProvider> });
const openBoostTab = () => fireEvent.click(screen.getByRole("tab", { name: /Boost/ }));

describe("Pool details page DAO notice", () => {
    it("warns when you pick a simple reward to lock LP shares in that a DAO uses", async () => {
        withOpenProposals(2);
        renderPage();
        openBoostTab();
        expect(screen.queryByTestId(NOTICE)).toBeNull();

        fireEvent.click(await screen.findByRole("radio", { name: new RegExp(`Reward #${rewardId}`) }));

        expect(await screen.findByTestId(NOTICE)).toHaveTextContent("This reward's stake votes in DAO Club. Stake you add now won't count on its 2 open proposals");
        expect(scan.sources).toEqual([`sr/${rewardId}`]);
    });

    it("says nothing about a reward no DAO uses", async () => {
        renderPage();
        openBoostTab();
        fireEvent.click(await screen.findByRole("radio", { name: new RegExp(`Reward #${rewardId}`) }));

        await waitFor(() => expect(scan.sources).toEqual([`sr/${rewardId}`]));
        await settle();
        expect(screen.queryByTestId(NOTICE)).toBeNull();
    });

    it("warns on the Unlock of a locked position that it lowers the votes on the open proposals", async () => {
        withOpenProposals(1);
        lockedStake();
        renderPage();

        expect(await screen.findByTestId(NOTICE)).toHaveTextContent(
            "Leaving now lowers your votes on 1 open proposal of DAO Club, and joining again won't bring them back.",
        );
        expect(screen.getByRole("button", { name: "Unlock" })).toBeEnabled();
    });

    it("says nothing on the Unlock when no proposal is open", async () => {
        scan.daos = { items: [{ id: 3, name: "Club", type: "stake" }], next_cursor: null };
        lockedStake();
        renderPage();

        await waitFor(() => expect(scan.proposalCalls).toBe(1));
        await settle();
        expect(screen.getByRole("button", { name: "Unlock" })).toBeInTheDocument();
        expect(screen.queryByTestId(NOTICE)).toBeNull();
    });
});

const sentMsg = () => txMock.mock.calls[txMock.mock.calls.length - 1][0][0].value;
const openRemoveTab = () => fireEvent.click(screen.getByRole("tab", { name: /Remove/ }));
const submit = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

describe("Pool details page reserves", () => {
    it("shows the USD value under both reserves once prices arrive after the first render", () => {
        const view = renderPage();
        const reserves = screen.getByTestId("pool-reserves");

        // The USDC side needs no price; the BZE side has none yet.
        expect(within(reserves).getByText("$1")).toBeInTheDocument();
        expect(within(reserves).queryByText("$2")).toBeNull();

        usdPrices = { ubze: 2 };
        view.rerender(<PoolDetailsPage />);

        expect(within(reserves).getByText("$2")).toBeInTheDocument();
        expect(within(reserves).getByText("$1")).toBeInTheDocument();
    });
});

describe("Pool details page Add Liquidity form", () => {
    const fill = () => fireEvent.change(screen.getByLabelText("BZE Amount"), { target: { value: "2" } });

    it("clears both amounts after liquidity is added", async () => {
        renderPage();
        fill();
        expect(screen.getByLabelText("USDC Amount")).toHaveValue("2");

        await submit("Add Liquidity");

        expect(sentMsg()).toMatchObject({ baseAmount: "2000000", quoteAmount: "2000000" });
        expect(screen.getByLabelText("BZE Amount")).toHaveValue("");
        expect(screen.getByLabelText("USDC Amount")).toHaveValue("");
        expect(screen.queryByText("Expected LP Tokens")).toBeNull();
    });

    it("keeps the amounts when the transaction fails", async () => {
        txResult = false;
        renderPage();
        fill();

        await submit("Add Liquidity");

        expect(txMock).toHaveBeenCalledTimes(1);
        expect(screen.getByLabelText("BZE Amount")).toHaveValue("2");
        expect(screen.getByLabelText("USDC Amount")).toHaveValue("2");
    });
});

describe("Pool details page Remove Liquidity form", () => {
    // An odd number of base units: half of it is not a whole base unit.
    const ODD_SHARES = "50000000000001";

    it("clears the amount and the percentage after a removal, so the next 50 % is half of what is left", async () => {
        userShares = new BigNumber(ODD_SHARES);
        const view = renderPage();
        openRemoveTab();
        fireEvent.click(screen.getByRole("button", { name: "50%" }));
        expect(screen.getByLabelText("LP Shares Amount")).toHaveValue("25.0000000000005");

        await submit("Remove Liquidity");

        expect(sentMsg()).toMatchObject({ lpTokens: "25000000000000" });
        expect(screen.getByLabelText("LP Shares Amount")).toHaveValue("");
        expect(screen.getByText("Amount to Remove").parentElement).toHaveTextContent("Amount to Remove0%");
        expect(screen.getByRole("button", { name: "50%" })).toHaveAttribute("aria-pressed", "false");
        expect(screen.getByRole("button", { name: "Remove Liquidity" })).toBeDisabled();

        // The position is now what is left; 50 % again is half of that, not the old amount.
        userShares = new BigNumber("25000000000001");
        view.rerender(<PoolDetailsPage />);
        fireEvent.click(screen.getByRole("button", { name: "50%" }));
        await submit("Remove Liquidity");

        expect(sentMsg()).toMatchObject({ lpTokens: "12500000000000" });
    });

    it("keeps the amount and the percentage when the transaction fails", async () => {
        txResult = false;
        userShares = new BigNumber(ODD_SHARES);
        renderPage();
        openRemoveTab();
        fireEvent.click(screen.getByRole("button", { name: "50%" }));

        await submit("Remove Liquidity");

        expect(txMock).toHaveBeenCalledTimes(1);
        expect(screen.getByLabelText("LP Shares Amount")).toHaveValue("25.0000000000005");
        expect(screen.getByRole("button", { name: "50%" })).toHaveAttribute("aria-pressed", "true");
    });

    it("sends the exact LP balance in base units at 100 %, leaving no dust", async () => {
        userShares = new BigNumber(ODD_SHARES);
        renderPage();
        openRemoveTab();
        fireEvent.click(screen.getByRole("button", { name: "100%" }));

        await submit("Remove Liquidity");

        expect(sentMsg()).toMatchObject({ lpTokens: ODD_SHARES });
    });
});

describe("Pool details page for an unknown pool", () => {
    it("shows the not found card and no forms once the pools have loaded", () => {
        poolLookup = { found: false, isLoadingData: false, isLoading: false };
        renderPage();

        expect(screen.getByTestId("not-found-card")).toBeInTheDocument();
        expect(screen.getByText("Pool not found")).toBeInTheDocument();
        expect(screen.getByText("We couldn't find one for this link. It may be on mainnet or testnet only.")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /Browse all pools/ })).toHaveAttribute("href", "/pools");
        expect(screen.queryByRole("tab")).toBeNull();
        expect(screen.queryByText("Pool Details")).toBeNull();
    });

    it("shows no card while the pools are still loading", () => {
        poolLookup = { found: false, isLoadingData: true, isLoading: true };
        renderPage();

        expect(screen.queryByTestId("not-found-card")).toBeNull();
        expect(screen.queryByText("Pool not found")).toBeNull();
    });

    it("keeps the card and shows no forms while a wallet's balances load", () => {
        poolLookup = { found: false, isLoadingData: false, isLoading: true };
        renderPage();

        expect(screen.getByTestId("not-found-card")).toBeInTheDocument();
        expect(screen.queryByRole("tab")).toBeNull();
        expect(screen.queryByText("Pool Details")).toBeNull();
    });

    it("shows the pool, not the card, when the id names a pool", () => {
        renderPage();

        expect(screen.queryByTestId("not-found-card")).toBeNull();
        expect(screen.getByRole("tab", { name: /Boost/ })).toBeInTheDocument();
    });
});
