import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { ChakraProvider } from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import { createHiveGlowSystem } from "@bze/bze-ui-kit";
import type { StakingRow } from "@/lib/staking-list";

const TICKERS: Record<string, string> = { ufmc: "FMC", uvdl: "VDL", ubze: "BZE", uatom: "ATOM", uctl: "CTL" };

vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...await importActual<typeof import("@bze/bze-ui-kit")>(),
    useAssets: () => ({ denomTicker: (d: string) => TICKERS[d] ?? d, denomDecimals: () => 6 }),
    useAsset: (d: string) => ({ asset: { denom: d, ticker: TICKERS[d] ?? d, decimals: 6, logo: "" } }),
    useAssetsValue: () => ({ denomUsdValue: () => new BigNumber(0) }),
    useLiquidityPools: () => ({ getPoolByLpDenom: () => undefined }),
    useEpochs: () => ({ hourEpochInfo: undefined }),
}));

import { ExploreTable, PositionsCard } from "./staking-table";

const wrapper = ({ children }: { children: ReactNode }) => (
    <ChakraProvider value={createHiveGlowSystem("dex")}>{children}</ChakraProvider>
);

function row(earn: string[], over: Partial<StakingRow> = {}): StakingRow {
    return {
        id: "compounded:ufmc",
        kind: "compounded",
        name: "FMC",
        stakingDenom: "ufmc",
        isLp: false,
        verified: true,
        status: earn.length > 0 ? "paying" : "airdrops",
        earn,
        totalStaked: "0",
        totalStakedUsd: new BigNumber(0),
        lockDays: 7,
        minStake: "0",
        searchTerms: [],
        source: {
            kind: "compounded",
            item: {
                denomReward: { staking_denom: "ufmc", staked_amount: "0", lock: 7, min_stake: "0" },
                unlocks: [],
            },
        } as StakingRow["source"],
        ...over,
    };
}

const pageOf = (earn: string[], over: Partial<StakingRow> = {}) => ({
    items: [row(earn, over)],
    page: 1,
    pageCount: 1,
    from: 1,
    to: 1,
    total: 1,
});

const renderEarn = (earn: string[]) => {
    render(<ExploreTable page={pageOf(earn)} isLoading={false} onStake={vi.fn()} onPage={vi.fn()} />, { wrapper });
    return within(screen.getByTestId("explore-row"));
};

afterEach(cleanup);

describe("Explore Earn cell", () => {
    it("shows one reward asset alone, with no plus", () => {
        const cell = renderEarn(["ufmc"]);
        expect(cell.getAllByTestId("earn-asset").map((el) => el.textContent)).toEqual(["FMC"]);
        expect(cell.queryByTestId("earn-more")).not.toBeInTheDocument();
    });

    it("puts a plus beside the first asset and lists the rest below, in configured order", () => {
        const cell = renderEarn(["uvdl", "ufmc"]);
        expect(cell.getAllByTestId("earn-asset").map((el) => el.textContent)).toEqual(["VDL", "FMC"]);
        expect(cell.getByTestId("earn-more")).toHaveTextContent("+");
        expect(cell.queryByText(/\+ \d+ tokens?/)).not.toBeInTheDocument();
    });

    it("lists every additional asset below the first", () => {
        const cell = renderEarn(["uvdl", "ufmc", "ubze", "uatom"]);
        expect(cell.getAllByTestId("earn-asset").map((el) => el.textContent)).toEqual(["VDL", "FMC", "BZE", "ATOM"]);
        expect(cell.getByTestId("earn-more")).toHaveTextContent("+");
    });

    it("shows the Daily column in the same configured prize order", () => {
        render(<ExploreTable page={pageOf(["uvdl", "ufmc"], {
            daily: [{ denom: "uvdl", amount: "575000000" }, { denom: "ufmc", amount: "4000000000" }],
        })} isLoading={false} onStake={vi.fn()} onPage={vi.fn()} />, { wrapper });
        const cell = within(screen.getByTestId("explore-row"));
        expect(cell.getByText("Daily").parentElement?.textContent).toBe("Daily575VDL+ 1 more");
    });
});

describe("Your positions daily estimate", () => {
    const positionRow = (over: Partial<StakingRow>): StakingRow => row(over.earn ?? ["uvdl"], {
        id: "compounded:uvdl",
        name: "VDL",
        stakingDenom: "uvdl",
        position: {
            stake: "1000000",
            sharePct: 1,
            daily: [],
            pending: [],
            claimable: false,
            unlocks: [],
        },
        ...over,
    });

    it("leads with the first configured prize amount, then counts the rest", () => {
        render(
            <PositionsCard
                rows={[positionRow({
                    earn: ["uvdl", "ufmc"],
                    daily: [{ denom: "uvdl", amount: "575000000" }, { denom: "ufmc", amount: "4000000000" }],
                    position: {
                        stake: "1000000",
                        sharePct: 1,
                        daily: [{ denom: "uvdl", amount: "716414000" }, { denom: "ufmc", amount: "2000000000" }],
                        pending: [],
                        claimable: false,
                        unlocks: [],
                    },
                })]}
                nativeDenom="ubze"
                isLoading={false}
                onManage={vi.fn()}
                onClaim={vi.fn()}
            />,
            { wrapper },
        );
        const cell = within(screen.getByTestId("position-row"));
        expect(cell.getByText("≈ 716.414 VDL / day + 1 more")).toBeInTheDocument();
        expect(cell.queryByText(/FMC \/ day/)).not.toBeInTheDocument();
    });

    it("shows a one-reward position as that single asset", () => {
        render(
            <PositionsCard
                rows={[positionRow({
                    earn: ["ufmc"],
                    daily: [{ denom: "ufmc", amount: "3000000000" }],
                    position: {
                        stake: "1000000",
                        sharePct: 1,
                        daily: [{ denom: "ufmc", amount: "2500000" }],
                        pending: [],
                        claimable: false,
                        unlocks: [],
                    },
                })]}
                nativeDenom="ubze"
                isLoading={false}
                onManage={vi.fn()}
                onClaim={vi.fn()}
            />,
            { wrapper },
        );
        const cell = within(screen.getByTestId("position-row"));
        expect(cell.getByText("≈ 2.5 FMC / day")).toBeInTheDocument();
        expect(cell.queryByText(/\+ \d+ more/)).not.toBeInTheDocument();
    });
});
