import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";

const { coinParam, assetsLoading, pausedMock, lockBalance, usdPerCoin, history } = vi.hoisted(() => ({
    coinParam: { current: "ubze" },
    assetsLoading: { current: false },
    // USD per whole coin; 0 until prices "arrive".
    usdPerCoin: { current: 0 },
    history: { current: [] as { denom: string; amount: BigNumber; usdValue: BigNumber; blockHeight: string; timestamp: string }[] },
    pausedMock: vi.fn(),
    lockBalance: new Map<string, { denom: string; amount: string }>(),
}));

const ASSETS: Record<string, { denom: string; ticker: string; name: string; decimals: number; verified?: boolean }> = {
    ubze: { denom: "ubze", ticker: "BZE", name: "BeeZee", decimals: 6 },
    "factory/x/uhoney": { denom: "factory/x/uhoney", ticker: "HONEY", name: "Honey", decimals: 6 },
    "ibc/ABC": { denom: "ibc/ABC", ticker: "ATOM", name: "Atom", decimals: 6 },
    "ulp_1": { denom: "ulp_1", ticker: "LP1", name: "LP One", decimals: 6 },
    unew: { denom: "unew", ticker: "NEW", name: "Some new kind", decimals: 6 },
};

// One stable object, like the real hook between updates: the next-burn USD value must not depend
// on a new nextBurn each render to pick up prices.
const NEXT_BURN = { date: new Date(Date.now() + 3_600_000), coins: Object.keys(ASSETS).map(denom => ({ denom, amount: "1000000" })) };

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
    useSearchParams: () => ({ get: () => coinParam.current }),
}));
vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: undefined }) }));
vi.mock("@/hooks/useBurnerContext", () => ({ useBurnerContext: () => ({ lockBalance }) }));
vi.mock("@/hooks/useBurningHistory", () => ({ useBurningHistory: () => ({ burnHistory: history.current, isLoading: false }) }));
vi.mock("@/hooks/useNextBurning", () => ({
    useNextBurning: () => ({
        nextBurn: NEXT_BURN,
        isLoading: false,
    }),
}));
vi.mock("@/hooks/useAutomationPaused", () => ({ useAutomationPaused: () => pausedMock() }));
vi.mock("@/hooks/useRaffles", () => ({
    useRaffle: () => ({ winners: [], raffle: undefined, isLoading: false }),
    useRaffleContributions: () => ({ getPendingContribution: vi.fn(), removePendingContribution: vi.fn(), markAsClosed: vi.fn() }),
}));
vi.mock("@/components/burn-modal", () => ({ BurnModal: () => null }));
vi.mock("@/components/raffle-modal", () => ({ RaffleModal: () => null }));
vi.mock("@/components/raffle-info-modal", () => ({ RaffleInfoModal: () => null }));
vi.mock("@/components/raffle-result-animation", () => ({ RaffleResultAnimation: () => null }));
vi.mock("@/components/ui/asset_logo", () => ({ AssetLogo: () => null }));
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        useAssets: () => ({ getAsset: (d: string) => ASSETS[d], denomDecimals: () => 6, isLoading: assetsLoading.current }),
        // A new function each render, like the real hook when prices change.
        useAssetsValue: () => ({
            totalUsdValue: (items: { amount: BigNumber }[]) =>
                items.reduce((t, i) => t.plus(i.amount.multipliedBy(usdPerCoin.current)), new BigNumber(0)),
        }),
        useEpochs: () => ({ hourEpochInfo: undefined }),
    };
});

import CoinDetailPage from "./page";

function renderPage(denom: string) {
    coinParam.current = denom;
    return render(<CoinDetailPage />, {
        wrapper: ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>,
    });
}

beforeEach(() => {
    assetsLoading.current = false;
    usdPerCoin.current = 0;
    history.current = [];
    pausedMock.mockReturnValue(false);
    lockBalance.clear();
    lockBalance.set("ibc/ABC", { denom: "ibc/ABC", amount: "5000000" });
});

describe("Burner coin page, IBC coins", () => {
    it("explains that IBC coins are locked forever, not burned or exchanged", () => {
        renderPage("ibc/ABC");

        expect(screen.getByText("About IBC coins")).toBeInTheDocument();
        expect(screen.getByText(/BeeZee cannot burn them\. Locked forever: no one can take them back/)).toBeInTheDocument();
        expect(screen.queryByText(/exchange these coins to BZE/)).not.toBeInTheDocument();
    });

    it("tells one story: locked forever, small parts may go to the BZE pool as locked liquidity", () => {
        renderPage("ibc/ABC");

        expect(screen.getByText(/Locked forever: no one can take them back\. If the coin has a BZE pool, small parts can be added to it as liquidity, which stays locked too\./)).toBeInTheDocument();
        expect(screen.getByText("Locked forever")).toBeInTheDocument();
        expect(screen.queryByText("Never coming back")).not.toBeInTheDocument();
        expect(screen.queryByText(/Anyone can later add/)).not.toBeInTheDocument();
    });

    it("shows the Forever locked stat, Lock wording and Next locking", () => {
        renderPage("ibc/ABC");

        expect(screen.getByText("Forever locked")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Lock ATOM/ })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /Burn ATOM/ })).not.toBeInTheDocument();
        expect(screen.getByText("Next locking")).toBeInTheDocument();
        expect(screen.queryByText("Total ATOM burned")).not.toBeInTheDocument();
    });
});

describe("Burner coin page, other coins", () => {
    it("keeps the native coin page: burn wording, burned stat, no lock notices", () => {
        renderPage("ubze");

        expect(screen.getByRole("button", { name: /Burn BZE/ })).toBeInTheDocument();
        expect(screen.getByText("Total BZE burned")).toBeInTheDocument();
        expect(screen.getByText("Next burning")).toBeInTheDocument();
        expect(screen.queryByText("Forever locked")).not.toBeInTheDocument();
        expect(screen.queryByText("About IBC coins")).not.toBeInTheDocument();
    });

    it("keeps the factory coin page: burn wording", () => {
        renderPage("factory/x/uhoney");

        expect(screen.getByRole("button", { name: /Burn HONEY/ })).toBeInTheDocument();
        expect(screen.getByText("Total HONEY burned")).toBeInTheDocument();
        expect(screen.queryByText("About IBC coins")).not.toBeInTheDocument();
    });

    it("keeps the LP page: its own notice, Lock wording, Forever locked", () => {
        renderPage("ulp_1");

        expect(screen.getByText("About locking LP coins")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Lock LP1/ })).toBeInTheDocument();
        expect(screen.getByText("Forever locked")).toBeInTheDocument();
        expect(screen.getByText("Next locking")).toBeInTheDocument();
        expect(screen.queryByText("About IBC coins")).not.toBeInTheDocument();
    });
});

describe("Burner coin page, Burn or Lock by the chain's rule", () => {
    it("locks a coin of any other kind (neither native nor factory)", () => {
        renderPage("unew");

        expect(screen.getByRole("button", { name: /Lock NEW/ })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /Burn NEW/ })).not.toBeInTheDocument();
        expect(screen.getByText("Forever locked")).toBeInTheDocument();
        expect(screen.getByText("Next locking")).toBeInTheDocument();
        expect(screen.queryByText("Total NEW burned")).not.toBeInTheDocument();
    });
});

describe("Burner coin page, next burn value", () => {
    it("shows the USD value of the next burning once prices arrive after the first render", () => {
        const view = renderPage("ubze");
        const next = () => screen.getByText("Next burning").closest("[data-testid='burn-stat']") as HTMLElement;

        expect(next()).not.toHaveTextContent("≈ $");

        usdPerCoin.current = 2;
        view.rerender(<CoinDetailPage />);

        expect(next()).toHaveTextContent("≈ $2");
    });

    it("shows the USD value of the total burned once prices arrive after the history", () => {
        history.current = [{ denom: "ubze", amount: new BigNumber(3), usdValue: new BigNumber(0), blockHeight: "10", timestamp: "—" }];
        const view = renderPage("ubze");
        const total = () => screen.getByText("Total BZE burned").closest("[data-testid='burn-stat']") as HTMLElement;

        expect(total()).not.toHaveTextContent("≈ $");

        usdPerCoin.current = 2;
        view.rerender(<CoinDetailPage />);

        expect(total()).toHaveTextContent("≈ $6");
    });
});

describe("Burner coin page, automation pause", () => {
    it("says Paused with the tooltip instead of the next burn date", () => {
        pausedMock.mockReturnValue(true);
        renderPage("ubze");

        const paused = screen.getByText("Paused");
        expect(paused.closest("[title]")).toHaveAttribute("title", expect.stringContaining("Burning is paused for now"));
        expect(screen.getByRole("button", { name: /Burn BZE/ })).toBeInTheDocument();
    });

    it("shows the date while running", () => {
        renderPage("ubze");

        expect(screen.queryByText("Paused")).not.toBeInTheDocument();
    });
});

describe("Burner coin page, unknown coin", () => {
    it("shows the shared not found card with a link back to the coin list", () => {
        renderPage("factory/x/unknown");

        expect(screen.getByTestId("not-found-card")).toBeInTheDocument();
        expect(screen.getByText("Coin not found")).toBeInTheDocument();
        expect(screen.getByText("We couldn't find one for this link. It may be on mainnet or testnet only.")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /Browse all coins/ })).toHaveAttribute("href", "/");
        expect(screen.queryByRole("button", { name: /Burn/ })).not.toBeInTheDocument();
    });

    it("does not show the card while the assets load", () => {
        assetsLoading.current = true;
        renderPage("factory/x/unknown");

        expect(screen.getByTestId("coin-loading")).toBeInTheDocument();
        expect(screen.queryByTestId("not-found-card")).not.toBeInTheDocument();
        expect(screen.queryByText("Coin not found")).not.toBeInTheDocument();
    });

    it("does not show the card for a known coin", () => {
        renderPage("ubze");

        expect(screen.queryByTestId("not-found-card")).not.toBeInTheDocument();
    });
});
