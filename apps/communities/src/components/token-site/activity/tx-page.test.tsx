import React from "react";
import {describe, expect, it, vi} from "vitest";
import {screen, waitFor} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {Asset} from "@bze/bze-ui-kit";
import {forbidNetwork} from "@bze/vitest-preset/no-network";

import {MSG, ScanError, type ScanTx, type ScanTxTransfer} from "@/lib/token-activity";
import {renderWithScan, scanClient} from "@/test-support/scan";

const NOAD = "factory/bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l/noadmin";
const TMS = "factory/bze142cru2h3xa6p4kajyg7wzcuweq0p72puyar263/utms";
const CTR = "factory/bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l/uctr";
const SIGNER = "bze1fkj4ngtlqcxs83q360fl6f8jn8phzh4y6y3y5k";
const DEX = "bze18mhtjwczlzqqgvw84uz8lrdv4hqule3jp8allp";
const HASH = "EDA31BBD24F96E51707CCC623670317FDE5AE23DC5F9EEB46E8B224AB159B3C0";

// The chain reads of an unstake's unlock line, and the assets naming a program's prize.
let poolLock = 14;
let programs: { reward_id: string; staking_denom: string; prize_denom: string; lock: number }[] = [];
let pendingEntries: { index: string; address: string; amount: string }[] = [];
const useTokenDenomReward = vi.fn((denom: string) => ({item: denom === NOAD ? {denomReward: {lock: poolLock}} : undefined}));
vi.mock("@bze/bze-ui-kit", async (importOriginal) => {
    const {createContext} = await import("react");
    return {
        ...(await importOriginal<typeof import("@bze/bze-ui-kit")>()),
        useAssets: () => ({denomTicker: (denom: string) => denom, denomDecimals: () => 6}),
        AssetsContext: createContext({assetsMap: new Map([["ubze", {denom: "ubze", ticker: "BZE"}]])}),
        useTokenDenomReward: (denom: string) => useTokenDenomReward(denom),
        getStakingRewards: async () => ({list: programs}),
        getAddressPendingUnlock: async () => pendingEntries,
    };
});

let hash = HASH;
vi.mock("next/navigation", async (importOriginal) => ({
    ...(await importOriginal<typeof import("next/navigation")>()),
    useSearchParams: () => new URLSearchParams({denom: NOAD, hash}),
}));

const open = vi.fn();
vi.mock("@/hooks/token-site/useTokenWallet", () => ({useTokenWallet: () => ({open})}));

vi.mock("./inner-site", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./inner-site")>()),
    InnerSite: ({children}: { children: (asset: Asset) => React.ReactNode }) => <>{children(ASSET)}</>,
}));

import {TxPage} from "./tx-page";

forbidNetwork();

const ASSET: Asset = {type: "factory", denom: NOAD, decimals: 6, name: "NoAdminToken", ticker: "NOAD", logo: "", stable: false, verified: false};

const SYMBOLS: Record<string, string> = {[NOAD]: "NOAD", [TMS]: "TMS", [CTR]: "CTR", ubze: "BZE"};
const mod = (name: string) => ({name, kind: "module"});
const leg = (seq: number, msg_index: number | null, sender: string, recipient: string, label: ScanTxTransfer["recipient_label"], denom: string, amount: string): ScanTxTransfer =>
    ({seq, msg_index, kind: "transfer", sender, sender_label: null, recipient, recipient_label: label, denom, amount, symbol: SYMBOLS[denom], exponent: 6});

const ROUTES = [`${TMS}_${NOAD}`, `${TMS}_ubze`, `${CTR}_ubze`];

// EDA3…B3C0 on testnet.
const SWAP: ScanTx = {
    height: 4099213, tx_index: 0, hash: HASH, time: "2026-11-05T21:05:21.889686Z", success: true, msg_count: 1, msg_types: [MSG.multiSwap],
    fee: [{denom: "ubze", amount: "3823"}], signer: SIGNER, signers: [SIGNER], fee_payer: SIGNER, memo: "communities.getbze.com",
    code: 0, error_log: null, gas_wanted: 382210, gas_used: 318659,
    messages: [{msg_index: 0, type_url: MSG.multiSwap, sender: SIGNER, module: "tradebin", body: {input: {denom: NOAD, amount: "10000000"}, routes: ROUTES}, events: []}],
    transfers: [
        leg(0, null, SIGNER, "bze17xpfvakm2amg962yls6f84z3kell8c5lda0te2", mod("Fee collector"), "ubze", "3823"),
        leg(1, 0, SIGNER, DEX, mod("DEX"), NOAD, "10000000"),
        leg(2, 0, DEX, "bze1cp", mod("CP fee collector"), NOAD, "6000"),
        leg(3, 0, DEX, "bze1burner", mod("Burner"), NOAD, "4000"),
        leg(4, 0, DEX, "bze1cp", mod("CP fee collector"), TMS, "95700"),
        leg(5, 0, DEX, "bze1cp", mod("CP fee collector"), "ubze", "11874"),
        leg(6, 0, DEX, "bze1burner", mod("Burner"), "ubze", "11874"),
        leg(7, 0, DEX, SIGNER, null, CTR, "6866381"),
        leg(8, 0, SIGNER, DEX, mod("DEX"), "ubze", "100000"),
        leg(9, 0, DEX, "bze1bfc", mod("Burner fee collector"), "ubze", "100000"),
    ],
    dex: null, ibc_transfers: null,
};

describe("TxPage", () => {
    it("sums a swap up in plain words, with its route and fees", async () => {
        hash = HASH;
        renderWithScan(<TxPage/>, scanClient({tx: vi.fn(async () => SWAP)}));

        expect(await screen.findByRole("heading", {level: 1, name: "Swapped 10 NOAD for 6.866381 CTR"})).toBeInTheDocument();
        expect(screen.getByText(/swapped NOAD for CTR through 3 pools on Nov 5, 2026 at 21:05 UTC\./)).toBeInTheDocument();
        expect(screen.getByTestId("tx-summary")).toHaveTextContent("plus a 0.1 BZE trading fee");
        expect(screen.getByTestId("tx-summary")).toHaveTextContent("≈ 0.686638 CTR per NOAD");

        const details = screen.getByTestId("tx-details");
        expect(details).toHaveTextContent("NOAD → TMS → BZE → CTR · 3 pools");
        expect(details).toHaveTextContent("0.01 NOAD · 0.0957 TMS · 0.023748 BZE");
        expect(details).toHaveTextContent("Network fee0.003823 BZE");
        expect(details).toHaveTextContent("Sent fromcommunities.getbze.com");
        expect(details).toHaveTextContent("Nov 5, 2026 · 21:05:21 UTC");
        expect(details).toHaveTextContent("Block4,099,213");
        expect(details).toHaveTextContent(HASH);

        await userEvent.click(screen.getByRole("button", {name: "Get NOAD"}));
        expect(open).toHaveBeenCalledWith("get");
    });

    it("says a transaction Scan hasn't indexed yet is pending", async () => {
        hash = "AB".repeat(32);
        renderWithScan(<TxPage/>, scanClient({tx: vi.fn().mockRejectedValue(new ScanError("not found", 404))}));

        expect(await screen.findByTestId("tx-not-indexed")).toHaveTextContent("Not indexed yet");
        expect(screen.getByText(hash)).toBeInTheDocument();
    });

    it("shows an error with Retry when Scan doesn't answer", async () => {
        hash = HASH;
        const tx = vi.fn().mockRejectedValue(new ScanError("BZE Scan unreachable", 0));
        renderWithScan(<TxPage/>, scanClient({tx}));

        expect(await screen.findByText(/Couldn.t load this transaction/)).toBeInTheDocument();
        const calls = tx.mock.calls.length;
        await userEvent.click(screen.getByRole("button", {name: "Retry"}));
        // Retry refetches; with nothing loaded yet the page shows its skeleton, then the error again.
        await waitFor(() => expect(tx.mock.calls.length).toBeGreaterThan(calls));
        expect(await screen.findByText(/Couldn.t load this transaction/)).toBeInTheDocument();
    });

    describe("an unstake", () => {
        const DAY = 24 * 60 * 60 * 1000;
        const day = (ms: number) => new Intl.DateTimeFormat("en-US", {month: "short", day: "numeric", year: "numeric", timeZone: "UTC"}).format(new Date(ms));

        const exitTx = (typeUrl: string, body: Record<string, unknown>, time: number, events: ScanTx["messages"][number]["events"] = []): ScanTx => ({
            ...SWAP, time: new Date(time).toISOString(), msg_types: [typeUrl], transfers: [leg(0, null, SIGNER, "bze1fee", mod("Fee collector"), "ubze", "5000")],
            messages: [{msg_index: 0, type_url: typeUrl, sender: SIGNER, module: "rewards", body, events}],
        });
        const poolExit = (time: number) => exitTx(MSG.exitDenomReward, {creator: SIGNER, denom: NOAD}, time, [
            {type: "bze.rewards.DenomRewardExitEvent", attrs: {denom: NOAD, address: SIGNER, amount: "700000"}},
        ]);

        it("from the holders pool says how much comes back and when", async () => {
            hash = HASH;
            poolLock = 14;
            const time = Date.now() - DAY;
            renderWithScan(<TxPage/>, scanClient({tx: vi.fn(async () => poolExit(time))}));

            expect(await screen.findByRole("heading", {level: 1, name: "Unstaked from the holders pool"})).toBeInTheDocument();
            expect(await screen.findByTestId("tx-unlock")).toHaveTextContent(`Unlocking 0.7 NOAD, back on ${day(time + 14 * DAY)}`);
        });

        it("from the holders pool says it is back once the lock has passed", async () => {
            hash = HASH;
            poolLock = 14;
            const time = Date.now() - 30 * DAY;
            renderWithScan(<TxPage/>, scanClient({tx: vi.fn(async () => poolExit(time))}));

            expect(await screen.findByTestId("tx-unlock")).toHaveTextContent(`Unlocked 0.7 NOAD on ${day(time + 14 * DAY)}`);
        });

        const programExitTx = (rewardIds: string[], time: number): ScanTx => ({
            ...exitTx(MSG.exitStaking, {}, time),
            msg_count: rewardIds.length,
            messages: rewardIds.map((reward_id, i) => ({msg_index: i, type_url: MSG.exitStaking, sender: SIGNER, module: "rewards", body: {creator: SIGNER, reward_id}, events: []})),
        });
        // The chain's pending-unlock store keys: `<epoch>/<rewardId>/<address>` for programs, `<epoch>/dr/<denom>/<address>` for pools.
        const pendingIn = (key: string) => ({index: `493600/${key}/${SIGNER}`, address: SIGNER, amount: "2500000"});

        it("from a program says when it comes back, without an amount, while the signer's unlock is pending", async () => {
            hash = HASH;
            programs = [{reward_id: "0007", staking_denom: NOAD, prize_denom: "ubze", lock: 7}];
            pendingEntries = [pendingIn("0007")];
            useTokenDenomReward.mockClear();
            const time = Date.now() - DAY;
            renderWithScan(<TxPage/>, scanClient({tx: vi.fn(async () => programExitTx(["0007"], time))}));

            expect(await screen.findByRole("heading", {level: 1, name: "Unstaked from the program paying BZE"})).toBeInTheDocument();
            expect(await screen.findByTestId("tx-unlock")).toHaveTextContent(`Unlocking, back on ${day(time + 7 * DAY)}`);
            expect(useTokenDenomReward).not.toHaveBeenCalled();
        });

        it("from a program shows no line when the signer has no pending unlock in it", async () => {
            hash = HASH;
            programs = [{reward_id: "0007", staking_denom: NOAD, prize_denom: "ubze", lock: 7}];
            // Another program's unlock and a holders pool unlock of the same token don't count.
            pendingEntries = [pendingIn("0008"), pendingIn(`dr/${NOAD}`)];
            renderWithScan(<TxPage/>, scanClient({tx: vi.fn(async () => programExitTx(["0007"], Date.now() - DAY))}));

            expect(await screen.findByRole("heading", {level: 1, name: "Unstaked from the program paying BZE"})).toBeInTheDocument();
            await new Promise((resolve) => setTimeout(resolve, 50));
            expect(screen.queryByTestId("tx-unlock")).not.toBeInTheDocument();
        });

        it("picks the exit of the program staking the token, not the first one", async () => {
            hash = HASH;
            programs = [
                {reward_id: "0008", staking_denom: CTR, prize_denom: "uother", lock: 30},
                {reward_id: "0007", staking_denom: NOAD, prize_denom: "ubze", lock: 7},
            ];
            pendingEntries = [pendingIn("0007"), pendingIn("0008")];
            const time = Date.now() - DAY;
            renderWithScan(<TxPage/>, scanClient({tx: vi.fn(async () => programExitTx(["0008", "0007"], time))}));

            expect(await screen.findByRole("heading", {level: 1, name: "Unstaked from the program paying BZE"})).toBeInTheDocument();
            expect(await screen.findByTestId("tx-unlock")).toHaveTextContent(`Unlocking, back on ${day(time + 7 * DAY)}`);
        });

        it("names a program by its number when its prize asset is unknown, and shows no line for another token's program", async () => {
            hash = HASH;
            programs = [{reward_id: "0007", staking_denom: CTR, prize_denom: "uunknown", lock: 7}];
            pendingEntries = [pendingIn("0007")];
            renderWithScan(<TxPage/>, scanClient({tx: vi.fn(async () => programExitTx(["0007"], Date.now() - DAY))}));

            expect(await screen.findByRole("heading", {level: 1, name: "Unstaked from reward program #7"})).toBeInTheDocument();
            await new Promise((resolve) => setTimeout(resolve, 50));
            expect(screen.queryByTestId("tx-unlock")).not.toBeInTheDocument();
        });
    });
});
