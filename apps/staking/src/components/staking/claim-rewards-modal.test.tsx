import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { WalletState } from "@interchain-kit/core";
import BigNumber from "bignumber.js";

const { txMock, clickableSuccessMock } = vi.hoisted(() => ({ txMock: vi.fn(), clickableSuccessMock: vi.fn() }));

// Wallet, tx, fee, price and asset hooks are stubbed; the rest of ui-kit stays real.
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        useAssets: () => ({
            nativeAsset: { denom: "ubze", ticker: "BZE", decimals: 6 },
            denomTicker: (denom: string) => ({ ubze: "BZE", uatom: "ATOM" }[denom] ?? denom),
            denomDecimals: () => 6,
        }),
        useAssetPrice: () => ({ price: undefined }),
        usePausedMessages: () => ({ isPaused: false }),
        useSDKTx: () => ({ tx: txMock, progressTrack: "" }),
        useCanAffordTx: () => ({ canAfford: true, message: "" }),
        useToast: () => ({ toast: { success: vi.fn(), error: vi.fn(), clickableSuccess: clickableSuccessMock } }),
    };
});
vi.mock("@interchain-kit/react", () => ({
    useChain: () => ({ address: "bze1me", status: WalletState.Connected, connect: vi.fn() }),
}));

import { ClaimRewardsModal } from "./claim-rewards-modal";

const event = (type: string, amount: string) => ({ type, attributes: [{ key: "amount", value: amount, index: true }] });

function renderModal() {
    const onSuccess = vi.fn();
    render(
        <ClaimRewardsModal
            isOpen
            onClose={vi.fn()}
            onSuccess={onSuccess}
            rewardEntries={[
                // pending amounts read before signing: the toast must not use them
                { validatorAddress: "bzevaloper1alice", moniker: "Alice Node", rewards: new BigNumber("1000000") },
                { validatorAddress: "bzevaloper1bob", moniker: "Bob Node", rewards: new BigNumber("2000000") },
            ]}
        />,
        {
            wrapper: ({ children }: { children: ReactNode }) => (
                <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
            ),
        },
    );
    return { onSuccess };
}

function txSucceedsWith(res: Record<string, unknown>) {
    txMock.mockImplementation(async (_msgs: unknown, options: { onSuccess: (r: unknown) => void }) => {
        options.onSuccess({ txhash: "ABC123", height: 9, code: 0, ...res });
        return true;
    });
}

beforeEach(() => {
    txMock.mockReset();
    clickableSuccessMock.mockReset();
});

describe("ClaimRewardsModal", () => {
    it("toasts the amount the transaction paid out, from its withdraw_rewards events", async () => {
        txSucceedsWith({
            events: [
                event("withdraw_rewards", "1250000ubze"),
                event("withdraw_rewards", "2500000ubze,100000uatom"),
                event("withdraw_commission", "7000000ubze"),
            ],
        });
        const user = userEvent.setup();
        const { onSuccess } = renderModal();

        await user.click(screen.getByRole("button", { name: "Claim (2)" }));

        const [, options] = txMock.mock.calls[0];
        expect(options).toMatchObject({ successToast: false });
        expect(clickableSuccessMock).toHaveBeenCalledTimes(1);
        expect(clickableSuccessMock).toHaveBeenCalledWith(
            "Rewards claimed",
            expect.any(Function),
            "View on Explorer",
            "Claimed 3.75 BZE, 0.1 ATOM from 2 validators",
        );
        expect(onSuccess).toHaveBeenCalledTimes(1);
    });

    it('says only "Rewards claimed" when the amount cannot be read from the transaction', async () => {
        txSucceedsWith({ events: [] });
        const user = userEvent.setup();
        renderModal();

        await user.click(screen.getByRole("button", { name: "Claim (2)" }));

        expect(clickableSuccessMock).toHaveBeenCalledTimes(1);
        expect(clickableSuccessMock).toHaveBeenCalledWith("Rewards claimed", expect.any(Function), "View on Explorer", undefined);
    });

    // BFE-314: Claim All shows as soon as one validator passes the threshold, so the dialog
    // must list exactly the validators that pass it on their own.
    it("lists only the validators whose own reward is above 0.0001 BZE", () => {
        render(
            <ClaimRewardsModal
                isOpen
                onClose={vi.fn()}
                onSuccess={vi.fn()}
                rewardEntries={[
                    { validatorAddress: "bzevaloper1alice", moniker: "Alice Node", rewards: new BigNumber("200") },
                    { validatorAddress: "bzevaloper1bob", moniker: "Bob Node", rewards: new BigNumber("50") },
                    { validatorAddress: "bzevaloper1carol", moniker: "Carol Node", rewards: new BigNumber("50") },
                ]}
            />,
            {
                wrapper: ({ children }: { children: ReactNode }) => (
                    <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
                ),
            },
        );

        const list = within(screen.getByRole("group", { name: "Validators" }));
        expect(list.getByText("Alice Node")).toBeTruthy();
        expect(list.queryByText("Bob Node")).toBeNull();
        expect(list.queryByText("Carol Node")).toBeNull();
        expect(screen.getByRole("button", { name: "Claim (1)" })).toBeTruthy();
    });
});
