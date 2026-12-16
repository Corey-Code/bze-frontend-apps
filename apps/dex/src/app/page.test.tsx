import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import type { Asset } from "@bze/bze-ui-kit";
import type { LiquidityPoolSDKType } from "@bze/bzejs/bze/tradebin/store";
import { createAmmRouter, prettyAmount, setInLocalStorage, shortNumberFormat } from "@bze/bze-ui-kit";
import { exactOutputOvershoot, quoteExactInput, quoteExactOutput } from "@/lib/swap-quote";
import { rulesFor } from "@/test-support/css-rules";

// The swap page reads its assets, balances and the shared gas engine through ui-kit hooks.
// We mock those to feed state directly (no wallet / chain providers) and keep the rest of
// ui-kit real. vi.hoisted guarantees the mock state exists before the factories run.
const mocks = vi.hoisted(() => ({
    useMaxSpendable: vi.fn(),
    useFeeEstimate: vi.fn(),
    useCanAffordTx: vi.fn(),
    tx: vi.fn(),
    liquidAssets: [] as unknown[],
    pools: [] as unknown[],
    markets: [] as unknown[],
    halted: new Set<string>(),
    // Message type URLs on the x/circuit disable list.
    paused: [] as string[],
    balances: new Map<string, BigNumber>(),
    usdPrices: new Map<string, BigNumber>(),
    // A plain number: BigNumber is not imported yet when vi.hoisted runs.
    bzePrice: 0,
    // The taker fee useFeeEstimate resolves (in the denom the chain takes it in).
    takerFee: undefined as { denom: string; amount: string } | undefined,
    // What getAddressSwapHistory returns for the connected wallet.
    swapHistory: [] as unknown[],
    // The pools' data (by pool id) and whether the pools / markets are still loading.
    poolsData: new Map<string, unknown>(),
    poolsLoading: false,
    marketsLoading: false,
}));

vi.mock("@interchain-kit/react", () => ({
    useChain: () => ({ address: "bze1test" }),
}));

vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    const zeroGas = {
        denom: "ubze",
        amount: new BigNumber(0),
        displayAmount: new BigNumber(0),
        ticker: "BZE",
        isNative: true,
        isLoading: false,
        // The network fee the summary shows: 0.02 BZE.
        estimate: { denom: "ubze", amount: new BigNumber(20000) },
    };
    // One reference across renders, like the real hook's callbacks: the page's router is memoised
    // on them, so a new function per render would hide anything the router keeps between quotes.
    const isDenomHalted = (denom: string) => mocks.halted.has(denom);
    const isPoolHalted = (pool: { base: string; quote: string }) => mocks.halted.has(pool.base) || mocks.halted.has(pool.quote);
    return {
        ...actual,
        useAssets: () => ({
            denomTicker: (denom: string) => denom,
            denomDecimals: () => 6,
            getAsset: (denom: string) => (mocks.liquidAssets as Asset[]).find(a => a.denom === denom),
            nativeAsset: undefined,
            isVerifiedAsset: () => true,
            isLoading: false,
        }),
        useBalances: () => ({
            getBalanceByDenom: (denom: string) => ({ denom, amount: mocks.balances.get(denom) ?? new BigNumber(0) }),
            balances: [],
            assetsBalances: [],
            isLoading: false,
        }),
        useLiquidityPools: () => ({ pools: mocks.pools, liquidAssets: mocks.liquidAssets, poolsData: mocks.poolsData, isLoading: mocks.poolsLoading }),
        useHaltedDenoms: () => ({
            haltedDenoms: mocks.halted,
            isDenomHalted,
            isPoolHalted,
            isMarketHalted: () => false,
            isLoading: false,
        }),
        usePausedMessages: (urls: string[]) => {
            const paused = urls.filter(u => mocks.paused.includes(u));
            return { paused, isPaused: paused.length > 0 };
        },
        useToast: () => ({ toast: { error: vi.fn(), success: vi.fn() } }),
        useBZETx: () => ({ tx: mocks.tx, progressTrack: "" }),
        // Same contract as the real hook: USD price per whole token, amount in base (micro) units.
        useAssetsValue: () => ({
            denomUsdValue: (denom: string, uAmount: BigNumber) =>
                (mocks.usdPrices.get(denom) ?? new BigNumber(0)).multipliedBy(uAmount.shiftedBy(-6)),
        }),
        useTradingFees: () => ({ fees: {}, isLoading: false }),
        useMaxSpendable: (denom: string, spec: unknown, options?: unknown) => mocks.useMaxSpendable(denom, spec, options),
        useGasFeeEstimate: () => zeroGas,
        useFeeEstimate: (fee: unknown, options: unknown) => {
            mocks.useFeeEstimate(fee, options);
            return {
                resolvedFee: mocks.takerFee,
                maxSpendReserve: () => mocks.takerFee,
                isPreferredSelected: false,
                nativeBalanceDisplay: new BigNumber(0),
                preferredBalanceDisplay: new BigNumber(0),
                isLoading: false,
            };
        },
        useCanAffordTx: (input: unknown) => {
            mocks.useCanAffordTx(input);
            return { canAfford: true, shortfalls: [], shortOnFees: false, message: "", gasFee: zeroGas, isLoading: false };
        },
        getAddressSwapHistory: async () => mocks.swapHistory,
        // The home page's market list and BZE price; empty here, the swap card is under test.
        useMarkets: () => ({ markets: mocks.markets, getMarketData: () => undefined, isLoading: mocks.marketsLoading }),
        useAssetPrice: () => ({ price: new BigNumber(mocks.bzePrice), hasPrice: mocks.bzePrice > 0, isLoading: false }),
        // Stands for the row and its fee-details dialog: shows the label and the estimate it was given.
        FeeEstimateRow: ({ label, estimate }: { label: string; estimate?: { resolvedFee?: { denom: string; amount: string } } }) => (
            <div><span>{label}</span><span>{estimate?.resolvedFee ? `${estimate.resolvedFee.amount} ${estimate.resolvedFee.denom}` : "no estimate"}</span></div>
        ),
    };
});

import SwapPage from "./page";

// jsdom lacks what the asset picker's Select (zag + floating-ui) touches when it opens, also in
// animation frames that run after a test ends: stub them for the whole file.
if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
}
Element.prototype.scrollTo ??= function scrollTo() {};
Element.prototype.scrollIntoView ??= function scrollIntoView() {};

function makeAsset(ticker: string, denom: string): Asset {
    return {
        type: "factory",
        denom,
        decimals: 6,
        name: `${ticker} Token`,
        ticker,
        logo: "",
        stable: false,
        verified: true,
        supply: 1_000_000n,
    };
}

/** What useMaxSpendable returns for a balance of `balance` display units and `reserved` held back. */
function spendable(balance: string, reserved: string) {
    const displayAmount = new BigNumber(balance).minus(reserved);
    return {
        amount: displayAmount.shiftedBy(6),
        displayAmount,
        inputValue: displayAmount.toFixed(),
        balance: new BigNumber(balance).shiftedBy(6),
        reserved: new BigNumber(reserved).shiftedBy(6),
        isReserving: new BigNumber(reserved).gt(0),
        gasFee: {
            denom: "ubze",
            amount: new BigNumber(reserved).shiftedBy(6),
            displayAmount: new BigNumber(reserved),
            ticker: "BZE",
            isNative: true,
            isLoading: false,
        },
        isLoading: false,
    };
}

// No storage mock: the slippage round-trips through jsdom's localStorage exactly as in the app.
function renderSwap() {
    return render(<SwapPage />, {
        wrapper: ({ children }: { children: ReactNode }) => (
            <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
        ),
    });
}

const fromInput = () => screen.getAllByPlaceholderText("0.0")[0] as HTMLInputElement;
const toInput = () => screen.getAllByPlaceholderText("0.0")[1] as HTMLInputElement;

function pool(id: string, base: string, quote: string, reserveBase: string, reserveQuote: string): LiquidityPoolSDKType {
    return {
        id,
        base,
        quote,
        lp_denom: `ulp${id}`,
        creator: "bze1creator",
        fee: "0.003",
        reserve_base: reserveBase,
        reserve_quote: reserveQuote,
        stable: false,
    };
}

/** 5,000,000 BZE against 1,000 USDC: ~0.0002 USDC per BZE, 0.3 % fee. */
function bzeUsdcPool(reserveBase = "5000000000000", reserveQuote = "1000000000"): LiquidityPoolSDKType {
    return pool("1", "ubze", "uusdc", reserveBase, reserveQuote);
}

/** Both assets funded, BZE first ("from") and USDC second ("to"), one pool between them. */
function setupBzeUsdc(pools: LiquidityPoolSDKType[] = [bzeUsdcPool()]) {
    mocks.liquidAssets = [makeAsset("BZE", "ubze"), makeAsset("USDC", "uusdc")];
    mocks.pools = pools;
    mocks.balances.set("ubze", new BigNumber(10_000).shiftedBy(6));
    mocks.balances.set("uusdc", new BigNumber(5).shiftedBy(6));
    mocks.useMaxSpendable.mockImplementation((denom: string) =>
        denom === "ubze" ? spendable("10000", "0.0045") : spendable("5", "0"),
    );
}

beforeEach(() => {
    mocks.useMaxSpendable.mockReset();
    mocks.useFeeEstimate.mockReset();
    mocks.useCanAffordTx.mockReset();
    mocks.takerFee = undefined;
    mocks.tx.mockReset();
    mocks.balances.clear();
    mocks.usdPrices.clear();
    mocks.pools = [];
    mocks.markets = [];
    mocks.halted = new Set();
    mocks.paused = [];
    mocks.bzePrice = 0;
    mocks.swapHistory = [];
    mocks.poolsData = new Map();
    mocks.poolsLoading = false;
    mocks.marketsLoading = false;
    localStorage.clear();
});

describe("Swap page fee summary", () => {
    const row = (label: string) => screen.getByText(label).parentElement as HTMLElement;

    it("shows the swap fee, the DEX fee and the network fee, each in its own token", () => {
        setupBzeUsdc();
        mocks.takerFee = { denom: "uusdc", amount: "250000" };
        renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1000" } });

        // 0.3 % of the 1000 BZE sold, in BZE; one pool, so no pool count.
        expect(row("Swap Fee").textContent).toMatch(/≈ (2\.99\d*|3) ubze$/);
        // The row (with its details dialog) is handed the page's own estimate, the one the summary line is built from.
        expect(row("Taker Fee")).toHaveTextContent("250000 uusdc");
        expect(row("Network fee")).toHaveTextContent("up to 0.02 ubze");
    });

    it("totals the pool fees of every hop in the sold token and counts the pools", () => {
        // ATOM sorts first, so ATOM is sold; it reaches BZE through USDC (two 0.3 % pools).
        mocks.liquidAssets = [makeAsset("ATOM", "uatom"), makeAsset("BZE", "ubze")];
        mocks.pools = [bzeUsdcPool(), pool("2", "uusdc", "uatom", "1000000000", "100000000")];
        mocks.balances.set("uatom", new BigNumber(1000).shiftedBy(6));
        mocks.balances.set("ubze", new BigNumber(10).shiftedBy(6));
        mocks.useMaxSpendable.mockImplementation((denom: string) => ({ amount: new BigNumber(1000).shiftedBy(6), inputValue: "1000", isLoading: false, denom }));
        renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1" } });

        const text = row("Swap Fee").textContent ?? "";
        expect(text).toContain("(2 pools)");
        expect(text).toContain("uatom");
        // Two 0.3 % hops of 1 ATOM: just under 0.006 (the mocked ticker is the denom), which the first hop alone (0.003) is not.
        const amount = Number(/≈ ([\d.]+) uatom/.exec(text)?.[1]);
        expect(amount).toBeGreaterThan(0.0058);
        expect(amount).toBeLessThan(0.006);
    });
});

describe("Swap page Max button", () => {
    it("fills the spendable amount (balance minus gas) when selling the fee token", () => {
        // Both assets have a balance, so the list is alphabetical by ticker: BZE is "from".
        mocks.liquidAssets = [makeAsset("BZE", "ubze"), makeAsset("USDC", "uusdc")];
        mocks.balances.set("ubze", new BigNumber(10).shiftedBy(6));
        mocks.balances.set("uusdc", new BigNumber(5).shiftedBy(6));
        mocks.useMaxSpendable.mockImplementation((denom: string) =>
            denom === "ubze" ? spendable("10", "0.0045") : spendable("5", "0"),
        );
        renderSwap();

        fireEvent.click(screen.getByRole("button", { name: "Max" }));

        expect(fromInput().value).toBe("9.9955");
        // The reserve is sized for the worst case: a 3-hop route.
        expect(mocks.useMaxSpendable).toHaveBeenCalledWith("ubze", { kind: "swap", count: 3 }, { moduleFee: undefined });
    });

    it("keeps the taker fee back on Max too, so the affordability check accepts it", () => {
        // Regression: MAX reserved the gas only and the same form refused it for the taker fee.
        mocks.liquidAssets = [makeAsset("BZE", "ubze"), makeAsset("USDC", "uusdc")];
        mocks.balances.set("ubze", new BigNumber(10).shiftedBy(6));
        mocks.balances.set("uusdc", new BigNumber(5).shiftedBy(6));
        mocks.takerFee = { denom: "ubze", amount: "100000" };
        mocks.useMaxSpendable.mockImplementation((denom: string) =>
            denom === "ubze" ? spendable("10", "0.1045") : spendable("5", "0"),
        );
        renderSwap();

        fireEvent.click(screen.getByRole("button", { name: "Max" }));

        expect(fromInput().value).toBe("9.8955");
        expect(mocks.useMaxSpendable).toHaveBeenCalledWith("ubze", { kind: "swap", count: 3 }, { moduleFee: { denom: "ubze", amount: "100000" } });
    });

    it("fills the full balance when the sold asset is not the fee token", () => {
        // ATOM sorts before BZE, so ATOM is "from" and BZE is "to".
        mocks.liquidAssets = [makeAsset("ATOM", "uatom"), makeAsset("BZE", "ubze")];
        mocks.balances.set("uatom", new BigNumber(10).shiftedBy(6));
        mocks.balances.set("ubze", new BigNumber(10).shiftedBy(6));
        mocks.useMaxSpendable.mockImplementation((denom: string) =>
            denom === "ubze" ? spendable("10", "0.0045") : spendable("10", "0"),
        );
        renderSwap();

        fireEvent.click(screen.getByRole("button", { name: "Max" }));

        expect(fromInput().value).toBe("10");
        expect(mocks.useMaxSpendable).toHaveBeenCalledWith("uatom", { kind: "swap", count: 3 }, { moduleFee: undefined });
    });

    it("takes the percentage presets from the spendable balance, the same one Max fills", () => {
        mocks.liquidAssets = [makeAsset("BZE", "ubze"), makeAsset("USDC", "uusdc")];
        mocks.balances.set("ubze", new BigNumber(10).shiftedBy(6));
        mocks.balances.set("uusdc", new BigNumber(5).shiftedBy(6));
        mocks.useMaxSpendable.mockImplementation((denom: string) =>
            denom === "ubze" ? spendable("10", "0.0045") : spendable("5", "0"),
        );
        renderSwap();

        fireEvent.click(screen.getByRole("button", { name: "75%" }));
        expect(fromInput().value).toBe("7.496625");

        fireEvent.click(screen.getByRole("button", { name: "Max" }));
        expect(fromInput().value).toBe("9.9955");
    });
});

describe("Swap page asset picker keyboard", () => {
    // BZE and USDC are held (so BZE is "from", USDC "to"); VDL is listed but not held.
    beforeEach(() => {
        setupBzeUsdc();
        mocks.liquidAssets = [...mocks.liquidAssets, makeAsset("VDL", "uvdl")];
    });

    /** The "from" picker's trigger: it shows the picked ticker. */
    const fromTrigger = () => screen.getAllByRole("combobox")[0];
    async function openFromPicker() {
        const user = userEvent.setup();
        renderSwap();
        expect(fromTrigger()).toHaveTextContent("BZE");
        await user.click(fromTrigger());
        return { user, search: await screen.findByRole("textbox", { name: "Search assets" }) };
    }

    it("highlights the first match while typing, and Enter picks it", async () => {
        const { user, search } = await openFromPicker();

        await user.type(search, "VDL");
        expect(screen.getByRole("option", { name: /VDL/ })).toHaveAttribute("data-highlighted");
        await user.keyboard("{Enter}");

        expect(fromTrigger()).toHaveTextContent("VDL");
    });

    it("moves the highlight with the arrows before Enter", async () => {
        const { user, search } = await openFromPicker();

        // "token" matches all three, in the list order BZE, USDC, VDL.
        await user.type(search, "token");
        expect(screen.getByRole("option", { name: /BZE/ })).toHaveAttribute("data-highlighted");
        // One key at a time, each step seen before the next: the select works out the next row from
        // the highlight the page holds, so a second arrow sent before the first one's highlight is
        // back in the select would start from BZE again.
        await user.keyboard("{ArrowDown}");
        await waitFor(() => expect(screen.getByRole("option", { name: /USDC/ })).toHaveAttribute("data-highlighted"));
        await user.keyboard("{ArrowDown}");
        await waitFor(() => expect(screen.getByRole("option", { name: /VDL/ })).toHaveAttribute("data-highlighted"));
        expect(screen.getByRole("option", { name: /USDC/ })).not.toHaveAttribute("data-highlighted");
        await user.keyboard("{Enter}");

        expect(fromTrigger()).toHaveTextContent("VDL");
    });

    it("does nothing on Enter when no row matches", async () => {
        const { user, search } = await openFromPicker();

        await user.type(search, "zzz");
        expect(screen.getByText("No assets found")).toBeInTheDocument();
        await user.keyboard("{Enter}");

        expect(screen.getByRole("textbox", { name: "Search assets" })).toBeInTheDocument();
        expect(fromTrigger()).toHaveTextContent("BZE");
    });

    it("forgets the last search's highlight when it closes: Enter after reopening keeps the coin", async () => {
        const { user, search } = await openFromPicker();

        await user.type(search, "VDL");
        // Closed by its trigger, nothing picked.
        await user.click(fromTrigger());
        expect(fromTrigger()).toHaveTextContent("BZE");

        await user.click(fromTrigger());
        await screen.findByRole("textbox", { name: "Search assets" });
        await user.keyboard("{Enter}");

        expect(fromTrigger()).not.toHaveTextContent("VDL");
    });

    it("types a space into the search instead of picking a row", async () => {
        const { user, search } = await openFromPicker();

        await user.type(search, "VDL ");

        expect(search).toHaveValue("VDL ");
        expect(fromTrigger()).toHaveTextContent("BZE");
    });
});

describe("Swap page with a governance-halted denom", () => {
    const HALTED = "factory/bze1creator/uhalt";

    // ATOM reaches BZE only through the halted denom: ATOM -> HALTED -> BZE.
    beforeEach(() => {
        mocks.useMaxSpendable.mockImplementation(() => spendable("10", "0"));
        mocks.liquidAssets = [makeAsset("AAA", HALTED), makeAsset("ATOM", "uatom"), makeAsset("BZE", "ubze")];
        mocks.pools = [
            pool("1", "uatom", HALTED, "1000000000", "1000000000"),
            pool("2", HALTED, "ubze", "1000000000", "1000000000"),
        ];
        mocks.balances.set("uatom", new BigNumber(10).shiftedBy(6));
        mocks.balances.set("ubze", new BigNumber(10).shiftedBy(6));
    });

    it("never offers the halted denom, even when it would sort first", () => {
        // AAA (halted) holds the only balance, so without the halt it would be the default "from".
        mocks.balances.clear();
        mocks.balances.set(HALTED, new BigNumber(10).shiftedBy(6));
        mocks.halted = new Set([HALTED]);
        renderSwap();

        expect(screen.queryByText("AAA")).toBeNull();
        expect(screen.getAllByText("ATOM").length).toBeGreaterThan(0);
        expect(screen.getAllByText("BZE").length).toBeGreaterThan(0);
    });

    it("never routes through a halted pool", () => {
        mocks.halted = new Set([HALTED]);
        renderSwap();

        // ATOM is "from" and BZE "to"; the only path crosses the halted denom, so there is no route.
        fireEvent.change(fromInput(), { target: { value: "1" } });

        expect(toInput().value).toBe("");
        expect(screen.getByText("No Route Found")).toBeInTheDocument();
    });

    it("changes nothing when nothing is halted", () => {
        renderSwap();

        expect(screen.getAllByText("AAA").length).toBeGreaterThan(0);
        // AAA sorts first and becomes "from"; its pool with ATOM gives a route.
        fireEvent.change(fromInput(), { target: { value: "1" } });
        expect(toInput().value).not.toBe("");
        expect(screen.getByRole("button", { name: "Swap" })).toBeEnabled();
    });
});

describe("Swap page quoting", () => {
    it("quotes a typed amount on its own best route, not the route of an earlier keystroke", () => {
        // Mainnet's reserves when this form showed 10,000 BZE -> 2.407 USDC at a 43 % price impact:
        // the route through CTL wins while the amount is small and is far worse at 10,000 BZE.
        setupBzeUsdc([
            { ...pool("deep", "uusdc", "ubze", "2713223193", "6548411597254"), fee: "0.001" },
            { ...pool("thin-1", "uctl", "ubze", "2394257896228", "71632801980"), fee: "0.002" },
            { ...pool("thin-2", "uctl", "uusdc", "535991826238", "6822671"), fee: "0.002" },
        ]);
        renderSwap();

        for (const typed of ["1", "10", "100", "1000", "10000"]) {
            fireEvent.change(fromInput(), { target: { value: typed } });
        }

        expect(toInput().value).toBe("4.132881");
    });

    it("quotes the bought amount from the typed sold amount", () => {
        setupBzeUsdc();
        renderSwap();

        fireEvent.change(fromInput(), { target: { value: "1000" } });

        const expected = quoteExactInput(createAmmRouter([bzeUsdcPool()]), "ubze", "uusdc", new BigNumber(1000).shiftedBy(6))!;
        expect(toInput().value).toBe(expected.amountOut.shiftedBy(-6).toFixed(6));
        expect(screen.getByRole("button", { name: "Swap" })).toBeEnabled();
    });

    it("shows both rates of the quote in the summary, each read from the quoted amounts", () => {
        setupBzeUsdc();
        renderSwap();

        fireEvent.change(fromInput(), { target: { value: "1000" } });

        const expected = quoteExactInput(createAmmRouter([bzeUsdcPool()]), "ubze", "uusdc", new BigNumber(1000).shiftedBy(6))!;
        const sold = new BigNumber(1000);
        const bought = expected.amountOut.shiftedBy(-6);
        expect(screen.getByText(`1 BZE ≈ ${bought.dividedBy(sold).toFixed(6)} USDC`)).toBeInTheDocument();
        expect(screen.getByText(`1 USDC ≈ ${sold.dividedBy(bought).toFixed(6)} BZE`)).toBeInTheDocument();
    });

    it("shows both rates when the bought amount is typed, priced from the derived sold amount", () => {
        setupBzeUsdc();
        renderSwap();

        fireEvent.change(toInput(), { target: { value: "0.1" } });

        // The exact-output search may buy a little more than typed: the rate follows the quote.
        const expected = quoteExactOutput(createAmmRouter([bzeUsdcPool()]), "ubze", "uusdc", new BigNumber(0.1).shiftedBy(6))!;
        const sold = expected.amountIn.shiftedBy(-6);
        const bought = expected.amountOut.shiftedBy(-6);
        expect(fromInput().value).toBe(sold.toFixed(6));
        expect(screen.getByText(`1 BZE ≈ ${bought.dividedBy(sold).toFixed(6)} USDC`)).toBeInTheDocument();
        expect(screen.getByText(`1 USDC ≈ ${sold.dividedBy(bought).toFixed(6)} BZE`)).toBeInTheDocument();
    });

    it("resolves the taker fee after the input leaves and the minimum output lands, like the chain", () => {
        // Regression: the fee was resolved from the balances alone, so selling the fee token
        // was refused even when the output (BZE) pays the fee after the swap.
        setupBzeUsdc();
        renderSwap();

        fireEvent.change(fromInput(), { target: { value: "1000" } });

        const expected = quoteExactInput(createAmmRouter([bzeUsdcPool()]), "ubze", "uusdc", new BigNumber(1000).shiftedBy(6))!;
        const options = mocks.useFeeEstimate.mock.lastCall![1] as {
            reserved: { denom: string; amount: string }[];
            received: { denom: string; amount: string }[];
        };
        expect(options.reserved).toEqual([{ denom: "ubze", amount: "1000000000" }]);
        expect(options.received).toHaveLength(1);
        expect(options.received[0].denom).toBe("uusdc");
        const minOut = new BigNumber(options.received[0].amount);
        expect(minOut.gt(0) && minOut.lt(expected.amountOut)).toBe(true);
        expect(mocks.useCanAffordTx).toHaveBeenLastCalledWith(expect.objectContaining({ receive: options.received[0] }));
    });

    it("keeps a typed bought amount as typed and derives the sold amount from it", () => {
        setupBzeUsdc();
        renderSwap();

        fireEvent.change(toInput(), { target: { value: "0.1" } });

        // The field the user is typing in is never rewritten by the quote.
        expect(toInput().value).toBe("0.1");
        const soldMicro = new BigNumber(fromInput().value).shiftedBy(6);
        expect(soldMicro.isInteger()).toBe(true);
        expect(soldMicro.gt(0)).toBe(true);
        // ...and the sold amount is the smallest one that really buys 0.1 USDC.
        const router = createAmmRouter([bzeUsdcPool()]);
        expect(quoteExactInput(router, "ubze", "uusdc", soldMicro)!.amountOut.gte("100000")).toBe(true);
        expect(quoteExactInput(router, "ubze", "uusdc", soldMicro.minus(1))!.amountOut.lt("100000")).toBe(true);
        expect(screen.getByRole("button", { name: "Swap" })).toBeEnabled();
    });

    it("flips the pair with the typed amount staying on its asset, re-quoted for the new direction", () => {
        setupBzeUsdc();
        renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1000" } });
        const usdcForThousandBze = toInput().value;

        fireEvent.click(screen.getByRole("button", { name: "Switch assets" }));

        // BZE moved to the "to" side with its typed 1000; USDC is now sold, priced for the new
        // direction — not the dust the old flip produced by pricing the USDC amount as BZE.
        expect(toInput().value).toBe("1000");
        const soldUsdcMicro = new BigNumber(fromInput().value).shiftedBy(6);
        const router = createAmmRouter([bzeUsdcPool()]);
        expect(quoteExactInput(router, "uusdc", "ubze", soldUsdcMicro)!.amountOut.gte(new BigNumber(1000).shiftedBy(6))).toBe(true);
        expect(quoteExactInput(router, "uusdc", "ubze", soldUsdcMicro.minus(1))!.amountOut.lt(new BigNumber(1000).shiftedBy(6))).toBe(true);
        // Buying back the same 1000 BZE costs about what selling them paid out (fee aside).
        expect(soldUsdcMicro.shiftedBy(-6).minus(usdcForThousandBze).abs().lt(0.002)).toBe(true);
        expect(screen.getByRole("button", { name: "Swap" })).toBeEnabled();

        // Flipping back restores the original form exactly.
        fireEvent.click(screen.getByRole("button", { name: "Switch assets" }));
        expect(fromInput().value).toBe("1000");
        expect(toInput().value).toBe(usdcForThousandBze);
    });

    it("re-quotes when the pools change", () => {
        setupBzeUsdc();
        const { rerender } = renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1000" } });
        const before = toInput().value;

        // Half the USDC reserve: the same 1000 BZE now buys about half as much.
        mocks.pools = [bzeUsdcPool("5000000000000", "500000000")];
        rerender(<SwapPage />);

        const after = toInput().value;
        expect(after).not.toBe(before);
        expect(new BigNumber(after).dividedBy(before).toNumber()).toBeCloseTo(0.5, 2);
    });

    it("shows no route and disables the swap when the pools cannot serve the pair", () => {
        setupBzeUsdc([]);
        renderSwap();

        fireEvent.change(fromInput(), { target: { value: "1000" } });

        expect(toInput().value).toBe("");
        expect(screen.getByText("No Route Found")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "No Route Available" })).toBeDisabled();
    });

    it("submits the quote's exact amounts and clears the form once the swap lands", async () => {
        setupBzeUsdc();
        mocks.tx.mockImplementation(async (_msgs: unknown[], opts: { onSuccess?: () => void }) => opts.onSuccess?.());
        renderSwap();
        fireEvent.change(toInput(), { target: { value: "0.1" } });
        const soldMicro = new BigNumber(fromInput().value).shiftedBy(6);

        fireEvent.click(screen.getByRole("button", { name: "Swap" }));
        await screen.findByRole("button", { name: "Enter Amount" });

        expect(mocks.tx).toHaveBeenCalledTimes(1);
        const [msg] = mocks.tx.mock.calls[0][0] as { value: { input: { denom: string; amount: string }; minOutput: { denom: string; amount: string }; routes: string[] } }[];
        expect(msg.value.routes).toEqual(["1"]);
        expect(msg.value.input).toEqual({ denom: "ubze", amount: soldMicro.toFixed(0) });
        expect(msg.value.minOutput.denom).toBe("uusdc");
        // Default slippage is 1 % under the chain's whole-unit output for the sold amount, rounded
        // down; the quote reaches at least the 0.1 USDC typed.
        const chainOut = quoteExactInput(createAmmRouter([bzeUsdcPool()]), "ubze", "uusdc", soldMicro)!.amountOut;
        expect(chainOut.isInteger()).toBe(true);
        expect(chainOut.gte(100000)).toBe(true);
        expect(msg.value.minOutput.amount).toBe(chainOut.multipliedBy(0.99).integerValue(BigNumber.ROUND_FLOOR).toFixed());
        expect(fromInput().value).toBe("");
        expect(toInput().value).toBe("");
    });

    describe("when the typed bought amount is below the smallest swap the chain accepts", () => {
        /**
         * 1,000 USDC against 77,875,000 CTL at a 0.2 % fee: inputs under 500 uusdc truncate the fee
         * to zero, so the cheapest swap the chain takes is 0.0005 USDC, which buys ~38.9 CTL.
         */
        const dustPool = () => ({ ...pool("1", "uusdc", "uctl", "1000000000", "77875000000000"), fee: "0.002" });
        const ONE_CTL = new BigNumber(1).shiftedBy(6);
        const dustQuote = () => quoteExactOutput(createAmmRouter([dustPool()]), "uusdc", "uctl", ONE_CTL)!;
        const realCtl = () => dustQuote().amountOut.shiftedBy(-6).toFixed(6);
        const note = () => screen.queryByTestId("to-overshoot-note");
        const liveNote = () => `Smallest swap that reaches this is 0.0005 USDC, you will receive ~${prettyAmount(realCtl())} CTL`;
        const usdLines = () => screen.queryAllByText((_, el) => el?.tagName === "SPAN" && /^≈ \$.* USD$/.test(el.textContent ?? ""));

        /**
         * The form starts by selling the first funded asset, alphabetically: CTL when both are
         * funded, so CTL's balance is left empty when USDC is to be sold first.
         */
        function setupUsdcCtl(sold: "uusdc" | "uctl" = "uusdc") {
            mocks.liquidAssets = [makeAsset("USDC", "uusdc"), makeAsset("CTL", "uctl")];
            mocks.pools = [dustPool()];
            mocks.balances.set("uusdc", new BigNumber(5).shiftedBy(6));
            mocks.balances.set("uctl", new BigNumber(sold === "uctl" ? 10_000 : 0).shiftedBy(6));
            mocks.useMaxSpendable.mockImplementation((denom: string) =>
                denom === "uusdc" ? spendable("5", "0") : spendable("10000", "0"),
            );
        }

        /** Types `value` into To the way a user does: focus, type, leave. */
        function typeTo(value: string) {
            fireEvent.focus(toInput());
            fireEvent.change(toInput(), { target: { value } });
            fireEvent.blur(toInput());
        }

        it("is the case the fix is for: the cheapest quote overshoots 1 CTL by far", () => {
            const quote = dustQuote();
            expect(quote.amountIn.toFixed()).toBe("500");
            expect(quote.amountOut.gt(new BigNumber(38).shiftedBy(6))).toBe(true);
            expect(exactOutputOvershoot(quote, ONE_CTL)).toBe(true);
        });

        it("keeps the user's own text while they type, with a note on what the swap really buys", () => {
            setupUsdcCtl();
            renderSwap();

            fireEvent.focus(toInput());
            fireEvent.change(toInput(), { target: { value: "1" } });

            // No rewrite under the cursor; the note already says what the swap buys.
            expect(toInput().value).toBe("1");
            expect(fromInput().value).toBe("0.000500");
            expect(note()!.textContent).toBe(liveNote());
        });

        it("takes what the swap really buys as the bought amount once the user leaves the field", () => {
            setupUsdcCtl();
            renderSwap();

            typeTo("1");

            expect(toInput().value).toBe(realCtl());
            // The same smallest swap: re-quoting the real amount needs exactly the same input.
            expect(fromInput().value).toBe("0.000500");
            expect(note()!.textContent).toBe("Raised from 1 CTL: the smallest swap is 0.0005 USDC");
        });

        it("does not change an already corrected field when the user comes back to it", () => {
            setupUsdcCtl();
            renderSwap();
            typeTo("1");
            const shown = toInput().value;

            fireEvent.focus(toInput());

            expect(toInput().value).toBe(shown);
            expect(fromInput().value).toBe("0.000500");
        });

        it("drops the note once the user edits the corrected amount", () => {
            setupUsdcCtl();
            renderSwap();
            typeTo("1");

            fireEvent.focus(toInput());
            fireEvent.change(toInput(), { target: { value: "100" } });

            expect(toInput().value).toBe("100");
            expect(note()).toBeNull();
        });

        it("prices the USD line under To from what the swap buys, also while the typed text is shown", () => {
            setupUsdcCtl();
            mocks.usdPrices.set("uctl", new BigNumber("0.0128"));
            renderSwap();
            const realUsd = () => `≈ $${prettyAmount(new BigNumber(realCtl()).multipliedBy("0.0128"))} USD`;

            fireEvent.focus(toInput());
            fireEvent.change(toInput(), { target: { value: "1" } });

            // Only CTL has a price, so the one USD line is the one under To.
            expect(usdLines()[0].textContent).toBe(realUsd());
            expect(usdLines()[0].textContent).not.toBe("≈ $0.0128 USD");

            fireEvent.blur(toInput());
            expect(usdLines()[0].textContent).toBe(realUsd());
        });

        it("ends corrected after flipping a sold 1 CTL onto the bought side, the way users hit it", () => {
            setupUsdcCtl("uctl");
            renderSwap();
            fireEvent.change(fromInput(), { target: { value: "1" } });
            expect(note()).toBeNull();

            fireEvent.click(screen.getByRole("button", { name: "Switch assets" }));

            expect(fromInput().value).toBe("0.000500");
            expect(toInput().value).toBe(realCtl());
            expect(note()!.textContent).toBe("Raised from 1 CTL: the smallest swap is 0.0005 USDC");

            // Flipping back sells the CTL amount the field showed.
            fireEvent.click(screen.getByRole("button", { name: "Switch assets" }));
            expect(fromInput().value).toBe(realCtl());
            expect(note()).toBeNull();
        });

        it("flips the amount the To field showed, not the one typed before it was corrected", () => {
            setupUsdcCtl();
            renderSwap();
            typeTo("1");
            const shown = toInput().value;

            fireEvent.click(screen.getByRole("button", { name: "Switch assets" }));

            expect(fromInput().value).toBe(shown);
            expect(fromInput().value).not.toBe("1");
        });

        it("still submits the smallest swap with the minimum output taken from what it buys", async () => {
            setupUsdcCtl();
            mocks.tx.mockImplementation(async (_msgs: unknown[], opts: { onSuccess?: () => void }) => opts.onSuccess?.());
            renderSwap();
            typeTo("1");

            fireEvent.click(screen.getByRole("button", { name: "Swap" }));
            await screen.findByRole("button", { name: "Enter Amount" });

            const [msg] = mocks.tx.mock.calls[0][0] as { value: { input: { denom: string; amount: string }; minOutput: { denom: string; amount: string } } }[];
            expect(msg.value.input).toEqual({ denom: "uusdc", amount: "500" });
            expect(msg.value.minOutput).toEqual({
                denom: "uctl",
                amount: dustQuote().amountOut.multipliedBy(0.99).integerValue(BigNumber.ROUND_FLOOR).toFixed(),
            });
        });

        it("shows no note and keeps the typed amount once it is above what the smallest swap buys", () => {
            setupUsdcCtl();
            renderSwap();

            typeTo("100");

            expect(toInput().value).toBe("100");
            expect(note()).toBeNull();
        });
    });
});

describe("Swap page slippage", () => {
    const presetButton = (name: string) => screen.getByRole("button", { name });
    const customInput = () => screen.getByLabelText("Custom slippage percent") as HTMLInputElement;
    // The editor lives in the summary, so it needs a quote first; "Change" opens it in place.
    const openEditor = () => fireEvent.click(screen.getByRole("button", { name: "Change" }));
    const submittedMinOutput = () => {
        const [msg] = mocks.tx.mock.calls[0][0] as { value: { minOutput: { amount: string } } }[];
        return new BigNumber(msg.value.minOutput.amount);
    };

    it("has no settings panel at the top of the form any more", () => {
        setupBzeUsdc();
        renderSwap();
        expect(screen.queryByRole("button", { name: "Swap settings" })).toBeNull();
        expect(screen.queryByLabelText("Custom slippage percent")).toBeNull();
    });

    it("offers 0.1% as a preset in the summary, applies it to the minimum output and closes the editor", async () => {
        setupBzeUsdc();
        renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1000" } });
        openEditor();

        fireEvent.click(presetButton("0.1%"));
        expect(screen.getByText(/0\.1% max slippage/)).toBeInTheDocument();
        expect(screen.queryByLabelText("Custom slippage percent")).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "Swap" }));
        await vi.waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        // 1,000 BZE buys 199,360 uusdc on chain; 0.1 % under it, rounded down, is 199,160.
        const expected = quoteExactInput(createAmmRouter([bzeUsdcPool()]), "ubze", "uusdc", new BigNumber(1000).shiftedBy(6))!;
        expect(expected.amountOut.toFixed()).toBe("199360");
        expect(submittedMinOutput().toFixed()).toBe("199160");
        expect(submittedMinOutput().toFixed()).toBe(expected.amountOut.multipliedBy(0.999).integerValue(BigNumber.ROUND_FLOOR).toFixed());
    });

    it("sends exactly the chain's whole-unit output as the minimum at 0% slippage", async () => {
        setupBzeUsdc();
        renderSwap();
        // 777 BZE: fee 2,331,000, real 774,669,000, floor(774669000 * 1e9 / (5e12 + 774669000)) = 154,909
        // uusdc; the un-truncated quote (154,909.8) rounded half-up would ask for 154,910 and fail.
        fireEvent.change(fromInput(), { target: { value: "777" } });
        openEditor();
        fireEvent.change(customInput(), { target: { value: "0" } });
        fireEvent.click(screen.getByRole("button", { name: "Done" }));
        expect(screen.getByText(/0% max slippage/)).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Swap" }));
        await vi.waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));

        expect(submittedMinOutput().toFixed()).toBe("154909");
    });

    it("offers no route when the swap would pay nothing out on chain", () => {
        setupBzeUsdc();
        renderSwap();

        // 0.001 BZE = 1,000 ubze: fee 3, real 997, output floor(0.1994) = 0 -> the chain refuses it.
        fireEvent.change(fromInput(), { target: { value: "0.001" } });

        expect(toInput().value).toBe("");
        expect(screen.getByText("No Route Found")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "No Route Available" })).toBeDisabled();
    });

    it("remembers a chosen preset after the page is opened again", () => {
        setupBzeUsdc();
        const first = renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1000" } });
        openEditor();
        fireEvent.click(presetButton("2%"));
        const storedKeys = Object.keys(localStorage);
        expect(storedKeys).toHaveLength(1);
        expect(storedKeys[0].endsWith(":amm:slippage")).toBe(true);
        first.unmount();

        renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1000" } });
        expect(screen.getByText(/2% max slippage/)).toBeInTheDocument();
        openEditor();

        expect(presetButton("2%")).toHaveAttribute("aria-pressed", "true");
        expect(presetButton("0.5%")).toHaveAttribute("aria-pressed", "false");
        expect(customInput().value).toBe("");
    });

    it("remembers a custom value and shows it back in the custom field", () => {
        setupBzeUsdc();
        const first = renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1000" } });
        openEditor();
        fireEvent.change(customInput(), { target: { value: "0.3" } });
        expect(presetButton("0.5%")).toHaveAttribute("aria-pressed", "false");
        fireEvent.click(screen.getByRole("button", { name: "Done" }));
        expect(screen.queryByLabelText("Custom slippage percent")).toBeNull();
        first.unmount();

        renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1000" } });
        expect(screen.getByText(/0\.3% max slippage/)).toBeInTheDocument();
        openEditor();

        expect(customInput().value).toBe("0.3");
        expect(presetButton("0.5%")).toHaveAttribute("aria-pressed", "false");
    });

    it("keeps the last valid slippage while the custom field holds something unusable", () => {
        setupBzeUsdc();
        renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1000" } });
        openEditor();

        fireEvent.change(customInput(), { target: { value: "0.3" } });
        fireEvent.change(customInput(), { target: { value: "99" } });

        expect(customInput().value).toBe("99");
        expect(screen.getByText(/0\.3% max slippage/)).toBeInTheDocument();
    });

    it("falls back to the default when the stored value is unusable", () => {
        setupBzeUsdc();
        setInLocalStorage("amm:slippage", "999", 0);
        renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1000" } });

        expect(screen.getByText(/1% max slippage/)).toBeInTheDocument();
    });

    it("toggles the editor from the summary line", () => {
        setupBzeUsdc();
        renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1000" } });

        openEditor();
        expect(screen.getByRole("group", { name: "Max slippage" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Close" })).toHaveAttribute("aria-expanded", "true");

        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        expect(screen.queryByRole("group", { name: "Max slippage" })).toBeNull();
    });
});

describe("Swap home order-book markets list", () => {
    it("draws each market with both of its pair's logos, like the pools list beside it", () => {
        setupBzeUsdc();
        mocks.markets = [{ base: "ubze", quote: "uusdc" }];
        renderSwap();

        const logo = screen.getByTestId("market-pair-logo");
        expect(logo.children).toHaveLength(2);
        const token = logo.firstElementChild!.firstElementChild as HTMLElement;
        expect(rulesFor(token)).toMatch(/width:\s*var\(--chakra-sizes-6\)/);
    });
});

describe("Swap home while it loads", () => {
    const volumeCard = () => screen.getAllByTestId("stat-card")[1];
    /** One pool's data; `isComplete` says whether both sides had a price when it was worked out. */
    const poolData = (usdVolume: number, isComplete: boolean) => ({ usdVolume: new BigNumber(usdVolume), usdValue: new BigNumber(0), isComplete });

    it("shows loading rows, not \"No…\" texts, and a shimmering 24h volume until the pools and markets load", () => {
        mocks.poolsLoading = true;
        mocks.marketsLoading = true;
        renderSwap();

        expect(screen.queryByText("No liquidity pools yet")).not.toBeInTheDocument();
        expect(screen.queryByText("No markets yet")).not.toBeInTheDocument();
        expect(screen.getAllByTestId("list-loading")).toHaveLength(2);
        expect(volumeCard()).toHaveTextContent("24h volume");
        expect(volumeCard()).toHaveAttribute("aria-busy", "true");
    });

    it("shows the \"No…\" texts once loaded with nothing to list", () => {
        renderSwap();

        expect(screen.getByText("No liquidity pools yet")).toBeInTheDocument();
        expect(screen.getByText("No markets yet")).toBeInTheDocument();
        expect(screen.queryByTestId("list-loading")).not.toBeInTheDocument();
    });

    it("keeps the 24h volume shimmering until the pools' data is in, then shows the sum", () => {
        setupBzeUsdc();
        mocks.bzePrice = 0.0002;
        const { rerender } = renderSwap();

        expect(volumeCard()).toHaveAttribute("aria-busy", "true");
        expect(volumeCard()).not.toHaveTextContent("$0");

        mocks.poolsData = new Map([["1", poolData(1234, true)]]);
        rerender(<SwapPage />);

        expect(volumeCard()).not.toHaveAttribute("aria-busy");
        expect(volumeCard()).toHaveTextContent(`$${shortNumberFormat(new BigNumber(1234))}`);
    });

    it("keeps shimmering while a priceable pool's data was built before the prices came in", () => {
        setupBzeUsdc();
        mocks.bzePrice = 0.0002;
        // Both sides have a price now, but the pool's data still dates from before the prices.
        mocks.usdPrices.set("ubze", new BigNumber("0.0002"));
        mocks.usdPrices.set("uusdc", new BigNumber(1));
        mocks.poolsData = new Map([["1", poolData(0, false)]]);
        const { rerender } = renderSwap();

        expect(volumeCard()).toHaveAttribute("aria-busy", "true");
        expect(volumeCard()).not.toHaveTextContent("$0");

        mocks.poolsData = new Map([["1", poolData(1234, true)]]);
        rerender(<SwapPage />);

        expect(volumeCard()).not.toHaveAttribute("aria-busy");
        expect(volumeCard()).toHaveTextContent(`$${shortNumberFormat(new BigNumber(1234))}`);
    });

    it("ends the shimmer when the pools' data is in but no pool could be priced", () => {
        setupBzeUsdc();
        mocks.bzePrice = 0.0002;
        mocks.poolsData = new Map([["1", poolData(0, false)]]);
        renderSwap();

        expect(volumeCard()).not.toHaveAttribute("aria-busy");
        expect(volumeCard()).toHaveTextContent("$0");
    });
});

describe("Swap page BZE price tile", () => {
    it("shows the full price from md and 4 significant digits on a phone, so it fits one line", () => {
        mocks.bzePrice = 0.764577;
        renderSwap();
        const value = screen.getAllByTestId("stat-value")[0];
        expect(value.textContent).toBe("$0.764577$0.7646");
    });
});

describe("Swap page USD values", () => {
    const usdLines = () => screen.queryAllByText((_, el) => el?.tagName === "SPAN" && /^≈ \$.* USD$/.test(el.textContent ?? ""));

    it("prices the typed amounts as whole tokens, not as base units", () => {
        setupBzeUsdc();
        mocks.usdPrices.set("ubze", new BigNumber("0.0002"));
        mocks.usdPrices.set("uusdc", new BigNumber(1));
        renderSwap();

        fireEvent.change(fromInput(), { target: { value: "847" } });

        // 847 BZE at $0.0002 is $0.1694; the bug priced it as 0.000847 BZE ($0.000000).
        const [fromUsd, toUsd] = usdLines();
        expect(fromUsd.textContent).toBe("≈ $0.169 USD");
        // At $1 per USDC the bought side is worth exactly its displayed amount.
        expect(toUsd.textContent).toBe(`≈ $${prettyAmount(new BigNumber(toInput().value))} USD`);
    });

    it("shows no USD value for an asset without a price", () => {
        setupBzeUsdc();
        renderSwap();

        fireEvent.change(fromInput(), { target: { value: "847" } });

        expect(usdLines()).toHaveLength(0);
    });
});

/** Chakra's rules for `el`, one per line (each ends where its declarations end). */
const ruleLines = (el: HTMLElement) => rulesFor(el).split("\n").map((rule) => rule.trim()).filter(Boolean);

/** The declarations Chakra emitted for `el` while `layout` is on <html>, inside the lg media query. */
function lgRulesIn(el: HTMLElement, layout: string): string {
    const pattern = new RegExp(String.raw`@media[^{]*min-width:\s*64rem[^{]*\{[^{]*html\[data-swap-layout="?${layout}"?\][^{]*\{(.*)$`);
    return ruleLines(el).map((rule) => pattern.exec(rule)?.[1]).filter(Boolean).join(";");
}

/** The element's own rules outside any media query or <html> attribute: what B and phones get. */
const defaultRules = (el: HTMLElement) =>
    ruleLines(el).filter((rule) => !rule.includes("@media") && !rule.includes("data-swap-layout")).join(";");

describe("Swap page top layouts", () => {
    afterEach(() => {
        delete document.documentElement.dataset.swapLayout;
    });

    it("is B by default: one column, and no lg column rule without the <html> attribute", () => {
        setupBzeUsdc();
        renderSwap();
        const top = screen.getByTestId("swap-top");
        expect(defaultRules(top)).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
        expect(defaultRules(top)).toMatch(/align-items:\s*start/);
        const unconditionalLg = ruleLines(top).filter((rule) => rule.includes("@media") && !rule.includes("data-swap-layout") && rule.includes("grid-template-columns"));
        expect(unconditionalLg).toEqual([]);
    });

    it("lays A out as two stretched columns, the card on the right, from lg up only", () => {
        setupBzeUsdc();
        renderSwap();
        const css = lgRulesIn(screen.getByTestId("swap-top"), "aligned");
        expect(css).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\) 460px/);
        expect(css).toMatch(/grid-template-areas:\s*"hero card" "stats card" "history history"/);
        expect(css).toMatch(/align-items:\s*stretch/);
    });

    it("lays C-3 out as the card on the left and the activity on the right, from lg up only", () => {
        setupBzeUsdc();
        renderSwap();
        const css = lgRulesIn(screen.getByTestId("swap-top"), "split");
        expect(css).toMatch(/grid-template-columns:\s*460px minmax\(0,\s*1fr\)/);
        expect(css).toMatch(/grid-template-areas:\s*"hero hero" "card stats" "card history"/);
        expect(css).toMatch(/align-items:\s*stretch/);
    });

    it("frames the swap card with the featured edge, 1.5 px wide in C-3", () => {
        setupBzeUsdc();
        renderSwap();
        const edge = screen.getByTestId("swap-card-edge");
        expect(defaultRules(edge)).toMatch(/background-image:[^;]*featured-?edge/i);
        expect(defaultRules(edge)).toMatch(/padding:\s*1px/);
        const split = lgRulesIn(edge, "split");
        expect(split).toMatch(/padding:\s*1\.5px/);
        expect(split).toMatch(/border-radius:\s*22px/);
        expect(lgRulesIn(edge, "aligned")).toBe("");
    });

    it("renders the swap card once and keeps the typed amount across layout switches", () => {
        setupBzeUsdc();
        renderSwap();
        expect(screen.getAllByPlaceholderText("0.0")).toHaveLength(2);

        fireEvent.change(fromInput(), { target: { value: "12" } });
        fireEvent.click(screen.getByRole("radio", { name: "Layout: swap left, activity right" }));
        expect(document.documentElement.getAttribute("data-swap-layout")).toBe("split");
        expect(localStorage.getItem("dex:swap-layout")).toBe("split");
        fireEvent.click(screen.getByRole("radio", { name: "Layout: swap centre stage" }));
        expect(document.documentElement.hasAttribute("data-swap-layout")).toBe(false);

        expect(screen.getAllByPlaceholderText("0.0")).toHaveLength(2);
        expect(fromInput().value).toBe("12");
    });

    it("shows B's stats as one figure box with the phone price, beside the stat cards", () => {
        mocks.bzePrice = 0.764577;
        renderSwap();
        expect(screen.getAllByTestId("stat-card")).toHaveLength(3);
        const figures = screen.getAllByTestId("figure-value");
        expect(figures).toHaveLength(3);
        expect(figures[0].textContent).toBe("$0.764577$0.7646");
    });
});


describe("Swap page with the swap message paused", () => {
    it("shows the paused notice and disables Swap when MsgMultiSwap is on the disable list", () => {
        setupBzeUsdc();
        mocks.paused = ["/bze.tradebin.MsgMultiSwap"];
        renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1" } });

        expect(toInput().value).not.toBe("");
        expect(screen.getByText("This action is paused on BeeZee for now.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Swap" })).toBeDisabled();
    });

    it("ignores other paused message types", () => {
        setupBzeUsdc();
        mocks.paused = ["/bze.tradebin.MsgCreateOrder"];
        renderSwap();
        fireEvent.change(fromInput(), { target: { value: "1" } });

        expect(screen.queryByText("This action is paused on BeeZee for now.")).toBeNull();
        expect(screen.getByRole("button", { name: "Swap" })).toBeEnabled();
    });
});

describe("Your Recent Swaps", () => {
    /** One aggregator swap row; executed_at is milliseconds. */
    function swapAt(executedAt: number, orderId = 1) {
        return {
            order_id: orderId, price: "0.0002", base_volume: "100", quote_volume: "0.02", executed_at: String(executedAt),
            order_type: "sell", maker: "bze1maker", taker: "bze1test", pool_id: "1", base: "ubze", quote: "uusdc",
        };
    }

    // Timestamps are built from local fields, so the expected text holds in every time zone.
    // A table and B lines print the full date-time; the C-3 tiles print the day as a heading and
    // only the time on each tile. All three are in the DOM (two hidden by CSS).
    it("shows each swap's date-time as one local 24 h text, with the year when it is not this year", async () => {
        setupBzeUsdc();
        mocks.swapHistory = [swapAt(new Date(2025, 11, 3, 23, 31).getTime())];
        renderSwap();

        expect(await screen.findAllByText("3 Dec 2025, 23:31")).toHaveLength(2);
        expect(screen.getAllByText("3 Dec 2025")).toHaveLength(1);
        expect(screen.getAllByText("23:31")).toHaveLength(1);
        expect(screen.queryByText(/Dec 3/)).not.toBeInTheDocument();
        expect(screen.queryByText(/11:31 PM/)).not.toBeInTheDocument();
    });

    it("leaves the year out for a swap from this year", async () => {
        setupBzeUsdc();
        mocks.swapHistory = [swapAt(new Date(new Date().getFullYear(), 2, 5, 9, 7).getTime())];
        renderSwap();

        expect(await screen.findAllByText("5 Mar, 09:07")).toHaveLength(2);
        expect(screen.getAllByText("5 Mar")).toHaveLength(1);
        expect(screen.getAllByText("09:07")).toHaveLength(1);
    });

    it("C-3: one heading per day, and the tiles under it show only the time", async () => {
        setupBzeUsdc();
        mocks.swapHistory = [
            swapAt(new Date(2025, 11, 4, 8, 15).getTime(), 3),
            swapAt(new Date(2025, 11, 3, 23, 31).getTime(), 2),
            swapAt(new Date(2025, 11, 3, 10, 2).getTime(), 1),
        ];
        renderSwap();

        expect(await screen.findAllByText("4 Dec 2025")).toHaveLength(1);
        expect(screen.getAllByText("3 Dec 2025")).toHaveLength(1);
        for (const time of ["08:15", "23:31", "10:02"]) {
            expect(screen.getAllByText(time)).toHaveLength(1);
        }
        // The heading comes before its day's tiles.
        const heading = screen.getByText("3 Dec 2025");
        const tile = screen.getByText("10:02");
        expect(heading.compareDocumentPosition(tile) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    describe("a swap over several pools", () => {
        const HASH = "8F3A0C2E5B7D9146A1C3E5F7092B4D6F8A1C3E5F7092B4D6F8A1C3E5F7092B4D";
        const at = new Date(2025, 11, 3, 23, 31).getTime();
        /** 1 CTR → 0.5 BZE on CTR/BZE, then 0.5 BZE → 130.742 VDL on VDL/BZE; newest (last hop) first, like Scan. */
        function hops(extra: Record<string, unknown> = {}) {
            return [
                { ...swapAt(at, 42), order_type: "buy", base: "uvdl", quote: "ubze", base_volume: "130.742", quote_volume: "0.5", pool_id: "uvdl_ubze", ...extra },
                { ...swapAt(at, 41), order_type: "sell", base: "uctr", quote: "ubze", base_volume: "1", quote_volume: "0.5", pool_id: "uctr_ubze", ...extra },
            ];
        }
        /** B's line for one swap: "paid → got". */
        const line = (text: string) => screen.queryAllByText((_, el) => el?.tagName === "SPAN" && el.textContent === text);

        it("joins the rows of one transaction into one swap: first input to last output", async () => {
            setupBzeUsdc();
            mocks.swapHistory = hops({ tx_hash: HASH });
            renderSwap();

            expect(await screen.findAllByText("3 Dec 2025, 23:31")).toHaveLength(2);
            expect(line("1 uctr → 130.742 uvdl")).toHaveLength(1);
            expect(screen.queryAllByText(/0\.5 ubze/)).toHaveLength(0);
            // A's Pool cell names both pools, first hop first.
            expect(screen.getByText("uctr / ubze, uvdl / ubze")).toBeInTheDocument();
        });

        it("still shows one entry per row when the server sends no hash", async () => {
            setupBzeUsdc();
            mocks.swapHistory = hops();
            renderSwap();

            expect(await screen.findAllByText("3 Dec 2025, 23:31")).toHaveLength(4);
            expect(line("0.5 ubze → 130.742 uvdl")).toHaveLength(1);
            expect(line("1 uctr → 0.5 ubze")).toHaveLength(1);
            expect(line("1 uctr → 130.742 uvdl")).toHaveLength(0);
        });

        it("never joins rows whose hash is empty", async () => {
            setupBzeUsdc();
            mocks.swapHistory = hops({ tx_hash: "" });
            renderSwap();

            expect(await screen.findAllByText("3 Dec 2025, 23:31")).toHaveLength(4);
            expect(line("1 uctr → 130.742 uvdl")).toHaveLength(0);
        });
    });
});
