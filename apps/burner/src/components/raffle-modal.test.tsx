import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";

// The modal reads the wallet, balance, asset and affordability from hooks. Mock them to feed
// state directly; no chain or wallet. Affordability always passes, as it does when the fee coin
// differs: the modal's own balance check against the ticket cost is what is under test.
const { balanceMock, assetMock, affordMock, pausedMock, txMock } = vi.hoisted(() => ({
    pausedMock: { urls: [] as string[] },
    txMock: vi.fn(),
    balanceMock: vi.fn(),
    assetMock: vi.fn(),
    affordMock: vi.fn(),
}));

vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: "bze1user" }) }));
vi.mock("@/hooks/useRaffles", () => ({ useRaffleContributions: () => ({ addPendingRaffleContribution: vi.fn() }) }));
vi.mock("@/components/ui/burner/dialog", async () => {
    const actual = await vi.importActual<typeof import("@/components/ui/burner/dialog")>("@/components/ui/burner/dialog");
    return {
        ...actual,
        BurnerDialog: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => <div>{children}{footer}</div>,
    };
});
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        getChainName: () => "beezee",
        useToast: () => ({ toast: { error: vi.fn() } }),
        useBZETx: () => ({ tx: txMock }),
        useBalance: () => balanceMock(),
        useAsset: () => assetMock(),
        useCanAffordTx: (input: unknown) => affordMock(input),
        usePausedMessages: (urls: string[]) => {
            const paused = urls.filter(u => pausedMock.urls.includes(u));
            return { paused, isPaused: paused.length > 0 };
        },
    };
});

import { RaffleModal } from "./raffle-modal";

function renderModal(ticketPrice: string, onClose = vi.fn()) {
    return render(
        <RaffleModal
            isOpen
            onClose={onClose}
            raffleName="HONEY Raffle"
            contributionPrice="1,500"
            ticketPrice={ticketPrice}
            currentPrize="10,000"
            winChance="1 in 10"
            ticker="HONEY"
            denom="factory/x/uhoney"
        />,
        { wrapper: ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider> },
    );
}

describe("RaffleModal", () => {
    beforeEach(() => {
        pausedMock.urls = [];
        txMock.mockReset();
        assetMock.mockReturnValue({ asset: { denom: "factory/x/uhoney", ticker: "HONEY", decimals: 6 } });
        affordMock.mockReturnValue({ canAfford: true, shortOnFees: false, message: "" });
    });

    it("prices tickets of 1,000+ units exactly and disables Join when the balance is short", () => {
        // 1500 HONEY per ticket, wallet holds 1000.
        balanceMock.mockReturnValue({ balance: { denom: "factory/x/uhoney", amount: "1000000000" } });
        renderModal("1500000000");

        expect(screen.getByText("1500.00 HONEY")).toBeTruthy();
        expect(screen.getByRole("button", { name: /Join raffle/ }).hasAttribute("disabled")).toBe(true);
        expect(affordMock).toHaveBeenLastCalledWith({
            spec: "join-raffle",
            spend: { denom: "factory/x/uhoney", amount: "1500000000" },
        });
    });

    it("enables Join when the balance covers the ticket cost", () => {
        balanceMock.mockReturnValue({ balance: { denom: "factory/x/uhoney", amount: "2000000000" } });
        renderModal("1500000000");

        expect(screen.getByRole("button", { name: /Join raffle/ }).hasAttribute("disabled")).toBe(false);
    });

    it("shows the paused notice and disables Join when MsgJoinRaffle is on the disable list", () => {
        pausedMock.urls = ["/bze.burner.MsgJoinRaffle"];
        balanceMock.mockReturnValue({ balance: { denom: "factory/x/uhoney", amount: "2000000000" } });
        renderModal("1500000000");

        expect(screen.getByText("This action is paused on BeeZee for now.")).toBeTruthy();
        expect(screen.getByRole("button", { name: /Join raffle/ }).hasAttribute("disabled")).toBe(true);
    });

    describe("the 50 entries per transaction limit", () => {
        const enter = (count: string) => fireEvent.change(screen.getByLabelText("Number of Contributions"), { target: { value: count } });
        const join = () => screen.getByRole("button", { name: /Join raffle/ });

        beforeEach(() => {
            // 1 HONEY per entry, plenty of balance: only the limit can stop the join.
            balanceMock.mockReturnValue({ balance: { denom: "factory/x/uhoney", amount: "1000000000" } });
            txMock.mockResolvedValue(true);
        });

        it("accepts 50 entries and sends them in one join", async () => {
            renderModal("1000000");
            enter("50");

            expect(screen.queryByText("You can contribute up to 50 times per transaction")).toBeNull();
            fireEvent.click(join());

            await waitFor(() => expect(txMock).toHaveBeenCalledTimes(1));
            expect(txMock.mock.calls[0][0][0].value.tickets).toBe(50n);
        });

        it("refuses 51 entries with the limit sentence and sends nothing", () => {
            renderModal("1000000");
            enter("51");

            expect(screen.getByText("You can contribute up to 50 times per transaction")).toBeTruthy();
            expect(join().hasAttribute("disabled")).toBe(true);
            fireEvent.click(join());
            expect(txMock).not.toHaveBeenCalled();
        });
    });

    describe("after the join", () => {
        beforeEach(() => {
            balanceMock.mockReturnValue({ balance: { denom: "factory/x/uhoney", amount: "2000000000" } });
        });

        it("closes the dialog when the join succeeds", async () => {
            txMock.mockResolvedValue(true);
            const onClose = vi.fn();
            renderModal("1500000000", onClose);

            fireEvent.click(screen.getByRole("button", { name: /Join raffle/ }));

            await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        });

        it("stays open when the join fails, ready to try again", async () => {
            txMock.mockResolvedValue(false);
            const onClose = vi.fn();
            renderModal("1500000000", onClose);

            fireEvent.click(screen.getByRole("button", { name: /Join raffle/ }));

            await waitFor(() => expect(txMock).toHaveBeenCalledTimes(1));
            // The submit settles: the button is usable again and the dialog was never closed.
            await waitFor(() => expect(screen.getByRole("button", { name: /Join raffle/ }).hasAttribute("disabled")).toBe(false));
            expect(onClose).not.toHaveBeenCalled();
        });
    });
});
