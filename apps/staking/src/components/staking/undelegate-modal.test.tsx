import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { WalletState } from "@interchain-kit/core";
import BigNumber from "bignumber.js";
import type { ValidatorSDKType } from "@bze/bzejs/cosmos/staking/v1beta1/staking";

// The modal pulls wallet, tx and fee hooks from ui-kit / interchain-kit; stub
// them and keep the rest of ui-kit (prettyAmount, …) real.
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        useAssets: () => ({ nativeAsset: { denom: "ubze", ticker: "BZE", decimals: 6 } }),
        useSDKTx: () => ({ tx: vi.fn(), progressTrack: "" }),
        useCanAffordTx: () => ({ canAfford: true, message: "" }),
        useToast: () => ({ toast: { success: vi.fn(), error: vi.fn() } }),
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

function renderModal(unbondingSeconds?: number) {
    return render(
        <UndelegateModal
            isOpen
            onClose={vi.fn()}
            validator={VALIDATOR}
            delegatedAmount={new BigNumber("5000000")}
            onSuccess={vi.fn()}
            unbondingSeconds={unbondingSeconds}
        />,
        {
            wrapper: ({ children }: { children: ReactNode }) => (
                <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
            ),
        },
    );
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("UndelegateModal", () => {
    it("states the unbonding period length", async () => {
        renderModal(14 * 86400);

        expect(await screen.findByText("14 days")).toBeInTheDocument();
        expect(screen.getByText(/the unbonding period\) and earn no rewards/)).toBeInTheDocument();
    });

    // a testnet's unbonding can be an hour: it used to read "0 days"
    it("states an unbonding period under a day in hours", async () => {
        renderModal(3600);

        expect(await screen.findByText("1 hour")).toBeInTheDocument();
    });

    it("falls back to the generic wording when the length is not loaded", async () => {
        renderModal(undefined);

        expect(
            await screen.findByText("Unstaked tokens will be locked for the unbonding period before becoming available."),
        ).toBeInTheDocument();
        expect(screen.queryByText(/are locked for/)).not.toBeInTheDocument();
    });

    // sanitizeNumberInput lets a lone "." through; BigNumber reads it as NaN, which is not
    // lte(0), so the button used to enable and send amount "NaN".
    it("keeps Unstake disabled for a lone decimal point", async () => {
        const user = userEvent.setup();
        renderModal("14");

        await user.type(await screen.findByPlaceholderText("0.00"), ".");

        expect(screen.getByRole("button", { name: /^Unstake/ })).toBeDisabled();
    });

    it("enables Unstake for a positive amount", async () => {
        const user = userEvent.setup();
        renderModal("14");

        await user.type(await screen.findByPlaceholderText("0.00"), "1");

        expect(screen.getByRole("button", { name: "Unstake 1 BZE" })).toBeEnabled();
    });
});
