import {describe, expect, it} from "vitest";
import {sumStakedAmount} from "@bze/bze-ui-kit";

import {formatShare, type SplitHolder, supplySplit, topWallets} from "./supply-split";

const moduleHolder = (address: string, balance: string): SplitHolder => ({address, balance, label: {kind: "module"}});
const wallet = (address: string, balance: string): SplitHolder => ({address, balance, label: null});

// NOAD on testnet (2026-11-05), base units with 6 decimals.
const NOAD_HOLDERS: SplitHolder[] = [
    wallet("creator", "965105382489"),
    wallet("w2", "17000000000"),
    wallet("w3", "9995000000"),
    moduleHolder("rewards", "7056000000"),
    moduleHolder("dex", "964433611"),
    wallet("w6", "614317350"),
    wallet("w7", "130856550"),
    moduleHolder("burner", "14010000"),
];

const amounts = (parts: ReturnType<typeof supplySplit>) => Object.fromEntries(parts.map((part) => [part.key, part.amount.toFixed()]));

describe("supplySplit", () => {
    it("splits NOAD's supply the way the canvas draws it", () => {
        const parts = supplySplit({
            supply: "1000880000000",
            staked: "25000000",
            rewardsModuleBalance: "7056000000",
            dexModuleBalance: "964433611",
            holders: NOAD_HOLDERS,
        });

        expect(parts.map((part) => part.label)).toEqual(["Staked", "Reward budgets", "On the DEX", "Top 10", "Rest"]);
        expect(amounts(parts)).toEqual({
            staked: "25000000",
            budgets: "7031000000",
            dex: "964433611",
            top10: "992845556389",
            rest: "14010000",
        });
        expect(parts.find((part) => part.key === "top10")?.share).toBeCloseTo(99.1973, 3);
    });

    it("takes the staked part from ui-kit's staked amount: holders pool + every program staking T", () => {
        const T = "factory/bze1owner/ut";
        const [staked] = supplySplit({
            supply: 1000,
            staked: sumStakedAmount(T, {staked_amount: "10"}, [
                {staking_denom: T, staked_amount: "5", payouts: 1, duration: 10},
                {staking_denom: T, staked_amount: "7", payouts: 10, duration: 10},
                {staking_denom: "ubze", staked_amount: "900", payouts: 1, duration: 10},
            ]).total,
            rewardsModuleBalance: 100,
            dexModuleBalance: 0,
            holders: [],
        });

        expect(staked.amount.toFixed()).toBe("22");
    });

    it("clamps the reward budgets and the rest at 0", () => {
        const parts = supplySplit({
            supply: 100,
            staked: 50,
            rewardsModuleBalance: 30,
            dexModuleBalance: 20,
            holders: [wallet("a", "90")],
        });

        expect(amounts(parts)).toMatchObject({budgets: "0", rest: "0"});
    });

    it("never counts twice what a top-10 wallet staked after the hourly snapshot", () => {
        // The snapshot still shows the whale's 400 in its wallet; 100 of it is staked by now (live).
        const parts = supplySplit({
            supply: 1000,
            staked: 100,
            rewardsModuleBalance: 100,
            dexModuleBalance: 50,
            holders: [wallet("whale", "400"), wallet("w2", "300"), wallet("w3", "200"), moduleHolder("rewards", "100")],
        });

        expect(amounts(parts)).toEqual({staked: "100", budgets: "0", dex: "50", top10: "850", rest: "0"});
        const total = parts.reduce((sum, part) => sum + part.share, 0);
        expect(total).toBeCloseTo(100, 10);
        expect(parts.find((part) => part.key === "top10")?.how).toBe("hourly snapshot, no modules");
    });

    it("keeps the top 10 at 0 when the live parts already take the whole supply", () => {
        const parts = supplySplit({supply: 100, staked: 80, rewardsModuleBalance: 80, dexModuleBalance: 40, holders: [wallet("a", "50")]});

        expect(amounts(parts)).toMatchObject({top10: "0", rest: "0"});
    });

    it("reads a missing or broken amount as 0", () => {
        const parts = supplySplit({
            supply: "",
            staked: "nope",
            rewardsModuleBalance: "",
            dexModuleBalance: "",
            holders: [],
        });

        expect(parts.every((part) => part.amount.isZero() && part.share === 0)).toBe(true);
    });
});

describe("topWallets", () => {
    it("keeps the ten biggest wallets and leaves modules and IBC escrows out", () => {
        const holders = [
            moduleHolder("rewards", "900"),
            {address: "escrow", balance: "800", label: {kind: "ibc_escrow"}},
            ...Array.from({length: 12}, (_, i) => wallet(`w${i}`, String(100 - i))),
        ];

        const top = topWallets(holders);

        expect(top).toHaveLength(10);
        expect(top.map((holder) => holder.address)).toEqual(Array.from({length: 10}, (_, i) => `w${i}`));
    });

    it("keeps labelled wallets that are no module", () => {
        expect(topWallets([{address: "named", balance: "1", label: {kind: "known"}}])).toHaveLength(1);
    });
});

describe("formatShare", () => {
    it.each([
        [99.19733, "99.20 %"],
        [0.70498, "0.70 %"],
        [0.0014, "< 0.01 %"],
        [0, "0 %"],
        [Number.NaN, "0 %"],
    ])("writes %s as %s", (percent, text) => {
        expect(formatShare(percent)).toBe(text);
    });
});
