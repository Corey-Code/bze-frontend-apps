import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { ChakraProvider } from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import type { StakingRewardParticipantSDKType, StakingRewardSDKType } from "@bze/bzejs/bze/rewards/store";
import { createHiveGlowSystem } from "@bze/bze-ui-kit";
import { RewardsStakingActionModal } from "@/components/ui/staking/rewards-staking-modals";

// The dialog's data hooks are faked; the DAO notice's Scan reads get an empty answer.
const ASSETS: Record<string, { ticker: string; decimals: number }> = { ubze: { ticker: "BZE", decimals: 6 }, uprize: { ticker: "PRIZE", decimals: 6 } };
vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: "bze1test" }) }));
vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...(await importActual<typeof import("@bze/bze-ui-kit")>()),
    usePausedMessages: () => ({ paused: [], isPaused: false }),
    useAsset: (denom: string) => ({ asset: ASSETS[denom] && { denom, ...ASSETS[denom] }, isLoading: false }),
    useAssets: () => ({ denomTicker: (d: string) => ASSETS[d]?.ticker ?? d, isLoading: false }),
    useAssetPrice: () => ({ price: new BigNumber(0) }),
    useBalance: () => ({ balance: { denom: "ubze", amount: new BigNumber(50_000_000) } }),
    useBZETx: () => ({ tx: vi.fn(), progressTrack: "" }),
    useToast: () => ({ toast: { error: vi.fn(), success: vi.fn() } }),
    useMaxSpendable: () => ({ amount: new BigNumber(50_000_000), balance: new BigNumber(50_000_000), inputValue: "50", isLoading: false }),
    useCanAffordTx: () => ({ canAfford: true, message: "", isLoading: false }),
    // the overview's unlock alerts read the hour epoch: none known here
    useEpochs: () => ({ getHourEpochInfo: () => undefined }),
}));

const REWARD = {
    reward_id: "018", staking_denom: "ubze", prize_denom: "uprize", prize_amount: "1000000", staked_amount: "100000000",
    min_stake: "1000000", lock: 7, duration: 30, payouts: 1, distributed_stake: "0",
} as unknown as StakingRewardSDKType;
const STAKE = { address: "bze1test", reward_id: "018", amount: "20000000", joined_at: "0.1" } as unknown as StakingRewardParticipantSDKType;

const wrapper = ({ children }: { children: ReactNode }) => <ChakraProvider value={createHiveGlowSystem("dex")}>{children}</ChakraProvider>;
const realFetch = globalThis.fetch;

beforeEach(() => {
    globalThis.fetch = (vi.fn(async () => new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200 }))) as unknown as typeof fetch;
});
afterEach(() => {
    cleanup();
    globalThis.fetch = realFetch;
});

// the dialog is named by its title
const open = (view: "actions" | "unstake" | "claim") =>
    render(<RewardsStakingActionModal onClose={vi.fn()} stakingReward={REWARD} userStake={STAKE} initialView={view} />, { wrapper });

describe("RewardsStakingActionModal titles", () => {
    it("names the reward number apart from the earned token", async () => {
        open("actions");
        expect(await screen.findByRole("dialog", { name: "Stake BZE and earn PRIZE · Reward #18" })).toBeInTheDocument();
    });

    it("does the same on the unstake step", async () => {
        open("unstake");
        expect(await screen.findByRole("dialog", { name: "Unstake your BZE · Reward #18" })).toBeInTheDocument();
    });

    it("does the same on the claim step", async () => {
        open("claim");
        expect(await screen.findByRole("dialog", { name: "Claim your PRIZE rewards · Reward #18" })).toBeInTheDocument();
    });
});
