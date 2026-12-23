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
    useLiquidityPools: () => ({ getPoolByLpDenom: () => undefined }),
    useEpochs: () => ({ hourEpochInfo: undefined }),
}));

import { ExploreTable } from "./staking-table";

const wrapper = ({ children }: { children: ReactNode }) => (
    <ChakraProvider value={createHiveGlowSystem("dex")}>{children}</ChakraProvider>
);

function row(earn: string[]): StakingRow {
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
    };
}

const pageOf = (earn: string[]) => ({
    items: [row(earn)],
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
    it("shows one reward asset and no leftover count", () => {
        const cell = renderEarn(["ufmc"]);
        expect(cell.getAllByTestId("earn-asset").map((el) => el.textContent)).toEqual(["FMC"]);
        expect(cell.queryByText(/\+ \d+ tokens?/)).not.toBeInTheDocument();
    });

    it("shows two or three reward assets without a leftover count", () => {
        const two = renderEarn(["ufmc", "uvdl"]);
        expect(two.getAllByTestId("earn-asset").map((el) => el.textContent)).toEqual(["FMC", "VDL"]);
        expect(two.queryByText(/\+ \d+ tokens?/)).not.toBeInTheDocument();
        cleanup();

        const three = renderEarn(["ufmc", "uvdl", "ubze"]);
        expect(three.getAllByTestId("earn-asset").map((el) => el.textContent)).toEqual(["FMC", "VDL", "BZE"]);
        expect(three.queryByText(/\+ \d+ tokens?/)).not.toBeInTheDocument();
    });

    it("shows the first three assets, then +n tokens for the rest", () => {
        const cell = renderEarn(["ufmc", "uvdl", "ubze", "uatom", "uctl"]);
        expect(cell.getAllByTestId("earn-asset").map((el) => el.textContent)).toEqual(["FMC", "VDL", "BZE"]);
        expect(cell.getByText("+ 2 tokens")).toBeInTheDocument();
    });

    it("uses the singular leftover count when one asset remains", () => {
        const cell = renderEarn(["ufmc", "uvdl", "ubze", "uatom"]);
        expect(cell.getByText("+ 1 token")).toBeInTheDocument();
    });
});
