import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { WalletState } from "@interchain-kit/core";
import BigNumber from "bignumber.js";
import type { ValidatorSDKType } from "@bze/bzejs/cosmos/staking/v1beta1/staking";

const { txMock, clickableSuccessMock } = vi.hoisted(() => ({ txMock: vi.fn(), clickableSuccessMock: vi.fn() }));

// Wallet, tx, fee and toast hooks are stubbed; the rest of ui-kit stays real.
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        useAssets: () => ({ nativeAsset: { denom: "ubze", ticker: "BZE", decimals: 6 } }),
        useSDKTx: () => ({ tx: txMock, progressTrack: "" }),
        useCanAffordTx: () => ({ canAfford: true, message: "" }),
        useToast: () => ({ toast: { success: vi.fn(), error: vi.fn(), clickableSuccess: clickableSuccessMock } }),
    };
});
vi.mock("@interchain-kit/react", () => ({
    useChain: () => ({ address: "bze1me", status: WalletState.Connected, connect: vi.fn() }),
}));

import { UndelegateModal } from "./undelegate-modal";

const VALIDATOR = {
    operator_address: "bzevaloper1alice",
    description: { moniker: "Alice Node" },
} as unknown as ValidatorSDKType;

beforeEach(() => {
    txMock.mockReset();
    clickableSuccessMock.mockReset();
});

// One toast per action: the generic "Transaction Successful" is off, the dialog's own toast links the tx.
describe("UndelegateModal success toast", () => {
    it("turns the generic toast off and shows one toast with the unstake and the explorer link", async () => {
        txMock.mockImplementation(async (_msgs: unknown, options: { onSuccess: (res: unknown) => void }) => {
            options.onSuccess({ txhash: "ABC123", height: 4, code: 0 });
            return true;
        });
        const onSuccess = vi.fn();
        const user = userEvent.setup();
        render(
            <UndelegateModal
                isOpen
                onClose={vi.fn()}
                validator={VALIDATOR}
                delegatedAmount={new BigNumber("5000000")}
                onSuccess={onSuccess}
            />,
            {
                wrapper: ({ children }: { children: ReactNode }) => (
                    <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
                ),
            },
        );

        await user.type(await screen.findByPlaceholderText("0.00"), "1");
        await user.click(screen.getByRole("button", { name: "Unstake 1 BZE" }));

        expect(txMock).toHaveBeenCalledTimes(1);
        expect(txMock.mock.calls[0][1]).toMatchObject({ successToast: false });
        expect(clickableSuccessMock).toHaveBeenCalledTimes(1);
        expect(clickableSuccessMock).toHaveBeenCalledWith(
            "Unstaking started",
            expect.any(Function),
            "View on Explorer",
            "Unstaking 1 BZE from Alice Node",
        );
        expect(onSuccess).toHaveBeenCalledTimes(1);
    });
});
