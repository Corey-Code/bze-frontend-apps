import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import type { LiquidityPoolSDKType } from "@bze/bzejs/bze/tradebin/store";

// The pools page reads three ui-kit hooks (pools, ticker lookup, balances) plus
// the app's navigation hook. We mock those to feed state directly — no wallet or
// chain providers — and keep the rest of ui-kit (formatters, logos, HighlightText)
// real. vi.hoisted guarantees the mock fns exist before the factories run.
const { useLiquidityPoolsMock, useAssetsMock, useBalancesMock, assetStub } = vi.hoisted(() => ({
    useLiquidityPoolsMock: vi.fn(),
    useAssetsMock: vi.fn(),
    useBalancesMock: vi.fn(),
    // Tickers useAsset hands out instead of the denom, and denoms it knows nothing about.
    assetStub: { tickers: {} as Record<string, string>, missing: new Set<string>() },
}));

vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        useLiquidityPools: () => useLiquidityPoolsMock(),
        useAssets: () => useAssetsMock(),
        useBalances: () => useBalancesMock(),
        // Cards resolve each side's asset; a benign stub keeps them rendering.
        useAsset: (denom: string) => ({
            asset: assetStub.missing.has(denom) ? undefined : {
                denom,
                ticker: assetStub.tickers[denom] ?? denom,
                name: denom,
                logo: "",
                decimals: 6,
                type: "factory",
                verified: false,
                stable: false,
                supply: 0n,
            },
        }),
    };
});

// Navigation touches next/navigation; the page only ever calls toLpPage on click.
vi.mock("@/hooks/useNavigation", () => ({
    useNavigation: () => new Proxy({}, { get: () => vi.fn() }),
}));

import LiquidityPoolsPage from "./page";
import { rulesFor } from "@/test-support/css-rules";

const POOLS = [
    { id: "1", base: "ubze", quote: "uusdc", lp_denom: "ulp/1" },
    { id: "2", base: "uatom", quote: "ubze", lp_denom: "ulp/2" },
] as unknown as LiquidityPoolSDKType[];

const TICKERS: Record<string, string> = { ubze: "BZE", uusdc: "USDC", uatom: "ATOM" };

function renderPools() {
    return render(<LiquidityPoolsPage />, {
        wrapper: ({ children }: { children: ReactNode }) => (
            <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
        ),
    });
}

beforeEach(() => {
    useLiquidityPoolsMock.mockReset();
    useAssetsMock.mockReset();
    useBalancesMock.mockReset();
    assetStub.tickers = {};
    assetStub.missing = new Set();

    // Stable across tests: ticker lookups and "no LP balance" for every pool.
    useAssetsMock.mockReturnValue({ denomTicker: (denom: string) => TICKERS[denom] ?? denom });
    useBalancesMock.mockReturnValue({ getBalanceByDenom: () => undefined });
});

describe("Liquidity pools page", () => {
    it("shows the created-nothing empty state when there are no pools", () => {
        useLiquidityPoolsMock.mockReturnValue({ pools: [], poolsData: new Map() });
        renderPools();

        expect(screen.getByText("No pools created yet")).toBeInTheDocument();
        expect(screen.queryByText("No pools found")).not.toBeInTheDocument();
    });

    it("shows the loading rows, not an empty state, while the first load is in flight", () => {
        useLiquidityPoolsMock.mockReturnValue({ pools: [], poolsData: new Map(), isLoading: true });
        renderPools();

        expect(screen.getByTestId("list-loading")).toBeInTheDocument();
        expect(screen.queryByText("No pools created yet")).not.toBeInTheDocument();
        // The count waits too: a shimmer, not "0 liquidity pools".
        expect(screen.queryByText(/^\d+ liquidity pools$/)).not.toBeInTheDocument();
        expect(screen.queryByText("No pools found")).not.toBeInTheDocument();
    });

    it("keeps the pools on screen while a later refresh is loading", () => {
        useLiquidityPoolsMock.mockReturnValue({ pools: POOLS, poolsData: new Map(), isLoading: true });
        renderPools();

        expect(screen.queryByTestId("list-loading")).not.toBeInTheDocument();
        expect(screen.getByText(/Showing 2 of 2 pools/)).toBeInTheDocument();
    });

    it("lists pools with the total count and a footer summary", () => {
        useLiquidityPoolsMock.mockReturnValue({ pools: POOLS, poolsData: new Map() });
        renderPools();

        expect(screen.getByText(/2 liquidity pools/)).toBeInTheDocument();
        expect(screen.getByText(/Showing 2 of 2 pools/)).toBeInTheDocument();
        // No user balances, so both pools land in the "All Pools" section
        // (rendered once for desktop and once for mobile).
        expect(screen.getAllByText("All Pools").length).toBeGreaterThan(0);
        expect(screen.queryByText("No pools created yet")).not.toBeInTheDocument();
    });

    it("filters by ticker as the user types, and can clear an empty result", async () => {
        const user = userEvent.setup();
        useLiquidityPoolsMock.mockReturnValue({ pools: POOLS, poolsData: new Map() });
        renderPools();

        const search = screen.getByPlaceholderText(/Search pools/i);

        // "atom" matches only the ATOM/BZE pool.
        await user.type(search, "atom");
        expect(screen.getByText(/Showing 1 of 2 pools/)).toBeInTheDocument();

        // A term matching nothing shows the "no results" state, not the list.
        await user.clear(search);
        await user.type(search, "zzz");
        expect(screen.getByText("No pools found")).toBeInTheDocument();
        expect(screen.queryByText(/Showing .* pools/)).not.toBeInTheDocument();

        // Clearing the search restores the full list.
        await user.click(screen.getByRole("button", { name: /Clear Search/i }));
        expect(screen.getByText(/Showing 2 of 2 pools/)).toBeInTheDocument();
    });

    it("shows My Liquidity as plain text, without a chip border", () => {
        useLiquidityPoolsMock.mockReturnValue({ pools: POOLS, poolsData: new Map() });
        useBalancesMock.mockReturnValue({
            getBalanceByDenom: (denom: string) => (denom === "ulp/1" ? { denom, amount: new BigNumber(5) } : undefined),
        });
        renderPools();

        const cells = screen.getAllByTestId("my-liquidity");
        expect(cells.length).toBeGreaterThan(0);
        for (const cell of cells) {
            expect(rulesFor(cell)).not.toMatch(/border-width/);
        }
    });

    it("names each pool's LP token by the LP asset's own ticker", () => {
        useLiquidityPoolsMock.mockReturnValue({ pools: POOLS, poolsData: new Map() });
        assetStub.tickers = { "ulp/1": "BZE/USDC LP", "ulp/2": "ATOM/BZE LP" };
        renderPools();

        // Rendered once for desktop and once for mobile.
        expect(screen.getAllByText("BZE/USDC LP")).toHaveLength(2);
        expect(screen.getAllByText("ATOM/BZE LP")).toHaveLength(2);
        expect(screen.queryByText(/-.* LP$/)).not.toBeInTheDocument();
    });

    it("falls back to base/quote LP when the LP asset is not in the assets map", () => {
        useLiquidityPoolsMock.mockReturnValue({ pools: POOLS, poolsData: new Map() });
        assetStub.missing = new Set(["ulp/1", "ulp/2"]);
        renderPools();

        expect(screen.getAllByText("ubze/uusdc LP")).toHaveLength(2);
        expect(screen.getAllByText("uatom/ubze LP")).toHaveLength(2);
        expect(screen.queryByText("ubze-uusdc LP")).not.toBeInTheDocument();
    });
});
