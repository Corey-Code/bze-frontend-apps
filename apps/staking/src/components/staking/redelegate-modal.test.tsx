import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { WalletState } from "@interchain-kit/core";
import BigNumber from "bignumber.js";
import type { ValidatorSDKType } from "@bze/bzejs/cosmos/staking/v1beta1/staking";

const { txMock, clickableSuccessMock } = vi.hoisted(() => ({ txMock: vi.fn(), clickableSuccessMock: vi.fn() }));

// The modal pulls wallet, tx and fee hooks from ui-kit / interchain-kit; stub
// them and keep the rest of ui-kit (prettyAmount, …) real.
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

import { dateTimeText } from "@bze/bze-ui-kit";
import { RedelegateModal } from "./redelegate-modal";
import type { RedelegationEntryInfo, RedelegationsReader } from "@/lib/redelegation-lock";

function validator(operator: string, moniker: string): ValidatorSDKType {
    return {
        operator_address: operator,
        description: { moniker },
        commission: { commission_rates: { rate: "0.05" } },
        tokens: "1000000",
    } as unknown as ValidatorSDKType;
}

const SOURCE = validator("bzevaloper1alice", "Alice Node");
const DEST = validator("bzevaloper1bob", "Bob Node");

function reader(entries: RedelegationEntryInfo[] = []): RedelegationsReader & { delegatorRedelegations: ReturnType<typeof vi.fn> } {
    return { delegatorRedelegations: vi.fn().mockResolvedValue(entries) };
}

function renderModal(redelegationsReader: RedelegationsReader = reader()) {
    return render(
        <RedelegateModal
            isOpen
            onClose={vi.fn()}
            sourceValidator={SOURCE}
            allValidators={[SOURCE, DEST]}
            delegatedAmount={new BigNumber("5000000")}
            onSuccess={vi.fn()}
            redelegationsReader={redelegationsReader}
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
    txMock.mockReset();
});

// sanitizeNumberInput lets a lone "." through. BigNumber reads it as NaN, which is not lte(0),
// so the button used to enable as "Move . BZE" and send amount "NaN".
describe("RedelegateModal amount validation", () => {
    it("keeps Move disabled for a lone decimal point", async () => {
        const user = userEvent.setup();
        renderModal();

        await user.click(await screen.findByRole("button", { name: /Bob Node/ }));
        await user.type(screen.getByPlaceholderText("0.00"), ".");

        expect(screen.getByRole("button", { name: /^Move/ })).toBeDisabled();
    });

    it("enables Move for a positive amount and a destination", async () => {
        const user = userEvent.setup();
        renderModal();

        await user.click(await screen.findByRole("button", { name: /Bob Node/ }));
        await user.type(screen.getByPlaceholderText("0.00"), "1");

        expect(screen.getByRole("button", { name: "Move 1 BZE" })).toBeEnabled();
    });
});

describe("RedelegateModal pending move into the source validator", () => {
    const future = (ms: number) => new Date(Date.now() + ms).toISOString();

    it("disables Move and says when stake moved here can move again", async () => {
        const later = future(3 * 86_400_000);
        const pending = reader([
            { dstValidator: "bzevaloper1alice", completionTime: future(86_400_000) },
            { dstValidator: "bzevaloper1alice", completionTime: later },
            { dstValidator: "bzevaloper1carol", completionTime: future(9 * 86_400_000) },
        ]);
        const user = userEvent.setup();
        renderModal(pending);

        expect(await screen.findByText(`Stake moved here can move again from ${dateTimeText(later)}.`)).toBeInTheDocument();
        expect(pending.delegatorRedelegations).toHaveBeenCalledWith("bze1me", "bzevaloper1alice");

        await user.click(screen.getByRole("button", { name: /Bob Node/ }));
        await user.type(screen.getByPlaceholderText("0.00"), "1");
        expect(screen.getByRole("button", { name: "Move 1 BZE" })).toBeDisabled();
    });

    it("keeps Move enabled when the moves into the source validator have completed", async () => {
        const done = reader([{ dstValidator: "bzevaloper1alice", completionTime: new Date(Date.now() - 1000).toISOString() }]);
        const user = userEvent.setup();
        renderModal(done);

        await waitFor(() => expect(done.delegatorRedelegations).toHaveBeenCalled());
        await user.click(await screen.findByRole("button", { name: /Bob Node/ }));
        await user.type(screen.getByPlaceholderText("0.00"), "1");

        expect(screen.getByRole("button", { name: "Move 1 BZE" })).toBeEnabled();
        expect(screen.queryByText(/can move again from/)).not.toBeInTheDocument();
    });

    it("keeps Move enabled when the pending moves cannot be read", async () => {
        const failing = { delegatorRedelegations: vi.fn().mockRejectedValue(new Error("down")) };
        vi.spyOn(console, "error").mockImplementation(() => {});
        const user = userEvent.setup();
        renderModal(failing);

        await waitFor(() => expect(failing.delegatorRedelegations).toHaveBeenCalled());
        await user.click(await screen.findByRole("button", { name: /Bob Node/ }));
        await user.type(screen.getByPlaceholderText("0.00"), "1");

        expect(screen.getByRole("button", { name: "Move 1 BZE" })).toBeEnabled();
    });
});

describe("RedelegateModal transaction", () => {
    it("passes abortOnSimulationError: true, turns the generic toast off and shows one toast with the tx link", async () => {
        txMock.mockImplementation(async (_msgs: unknown, options: { onSuccess: (res: unknown) => void }) => {
            options.onSuccess({ txhash: "ABC123", height: 7, code: 0 });
            return true;
        });
        const user = userEvent.setup();
        renderModal();

        await user.click(await screen.findByRole("button", { name: /Bob Node/ }));
        await user.type(screen.getByPlaceholderText("0.00"), "1");
        await user.click(screen.getByRole("button", { name: "Move 1 BZE" }));

        expect(txMock).toHaveBeenCalledTimes(1);
        const [messages, options] = txMock.mock.calls[0];
        expect(messages[0].typeUrl).toBe("/cosmos.staking.v1beta1.MsgBeginRedelegate");
        expect(options).toMatchObject({ abortOnSimulationError: true, successToast: false });
        expect(clickableSuccessMock).toHaveBeenCalledTimes(1);
        expect(clickableSuccessMock).toHaveBeenCalledWith("Stake moved", expect.any(Function), "View on Explorer", "Moved 1 BZE to Bob Node");
    });
});
