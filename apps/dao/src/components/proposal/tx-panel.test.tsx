import {describe, expect, it, vi} from "vitest";
import {render, screen} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import type {DaoProposalStatus} from "@bze/bze-ui-kit";
import type {FlowState} from "@/hooks/useActionFlow";
import {TxPanel} from "./tx-panel";

const renderPanel = (state: FlowState, status: DaoProposalStatus = "VOTING", executionError: string | null = null) => {
    const onRecheck = vi.fn();
    render(
        <ChakraProvider value={defaultSystem}>
            <TxPanel state={state} progress="" status={status} executionError={executionError} onRecheck={onRecheck} />
        </ChakraProvider>,
    );
    return {onRecheck};
};

describe("TxPanel (the transaction states)", () => {
    it("declined in the wallet: not sent, the choices kept", () => {
        renderPanel({phase: "failed", kind: "vote", error: "Request rejected", batches: 0, stage: "sign"});
        const panel = screen.getByTestId("action-error");
        expect(panel).toHaveAttribute("data-kind", "declined");
        expect(panel).toHaveTextContent("Not sent");
        expect(panel).toHaveTextContent("Request rejected");
        expect(panel).toHaveTextContent("Your choices are still here.");
        expect(panel).not.toHaveTextContent("You declined");
        expect(panel).not.toHaveTextContent("Nothing was sent");
    });

    it("a connection failure with no hash: Not sent, the error, no may-have-gone-through warning", () => {
        renderPanel({phase: "failed", kind: "vote", error: "The connection to the network dropped. Check your connection and try again.", batches: 0, stage: "sign"});
        const panel = screen.getByTestId("action-error");
        expect(panel).toHaveTextContent("Not sent");
        expect(panel).toHaveTextContent("The connection to the network dropped.");
        expect(panel).not.toHaveTextContent(/gone through|don't send it again/i);
    });

    it("a broadcast timeout is the only failure that warns the transaction may have landed", () => {
        renderPanel({phase: "unconfirmed", kind: "vote", error: "slow", batches: 0, txHash: "H9", baseline: ""} as FlowState);
        const panel = screen.getByTestId("action-unconfirmed");
        expect(panel).toHaveTextContent("Taking longer than usual");
        expect(panel).toHaveTextContent("don't send it again yet");
    });

    it("refused by the simulation: refused before signing, the plain reason first", () => {
        renderPanel({phase: "failed", kind: "settle", error: "Too early to settle.", batches: 0, stage: "prepare"});
        const panel = screen.getByTestId("action-error");
        expect(panel).toHaveAttribute("data-kind", "refused");
        expect(panel).toHaveTextContent("Refused before signing");
        expect(panel).toHaveTextContent("The chain would refuse it");
        expect(panel).toHaveTextContent("Too early to settle.");
        expect(panel).toHaveTextContent("nothing was signed or paid");
    });

    it("read again after an unconfirmed transaction: says the page shows the chain's answer", () => {
        renderPanel({phase: "rechecked", kind: "vote", txHash: "ABCDEF0123456789"});
        const panel = screen.getByTestId("action-rechecked");
        expect(panel).toHaveTextContent("The proposal was read again");
        expect(screen.getByTestId("tx-hash")).toHaveTextContent("ABCDEF0123456789");
        expect(panel).toHaveTextContent("Tx ABCD…6789");
    });

    it("confirmed but the proposal could not be read again: Read it again re-reads it", async () => {
        const {onRecheck} = renderPanel({phase: "sent", kind: "vote", txHash: "H1", reread: "failed", batches: 0});
        expect(screen.getByTestId("action-sent")).toHaveTextContent("could not be read again");
        await userEvent.click(screen.getByTestId("action-recheck"));
        expect(onRecheck).toHaveBeenCalledTimes(1);
    });

    describe("a settle whose actions failed is not a green Confirmed", () => {
        for (const kind of ["settle", "vote-settle"] as const) {
            it(`${kind} leaving the proposal EXECUTION_FAILED: the warning tone, Settled / The actions failed, the reason in words, the tx link`, () => {
                renderPanel({phase: "sent", kind, txHash: "7A13D72A00B8A4", reread: "ok", batches: 0}, "EXECUTION_FAILED", "message failed: insufficient funds");
                const panel = screen.getByTestId("action-sent");
                expect(panel).toHaveAttribute("data-tone", "warning");
                expect(panel).toHaveTextContent("Settled");
                expect(panel).toHaveTextContent("The actions failed");
                expect(panel).not.toHaveTextContent("Confirmed");
                expect(panel).toHaveTextContent("it passed, but its actions failed. They can be retried.");
                expect(screen.getByTestId("execution-failed-reason")).toHaveTextContent("Last recorded reason: a message failed (for example a spend from an empty treasury).");
                expect(screen.getByTestId("execution-failed-reason")).not.toHaveTextContent("(message failed)");
                expect(screen.getByTestId("tx-hash")).toHaveTextContent("7A13D72A00B8A4");
            });
        }

        it("without a known reason it says none", () => {
            renderPanel({phase: "sent", kind: "settle", txHash: "H1", reread: "ok", batches: 0}, "EXECUTION_FAILED");
            expect(screen.getByTestId("action-sent")).toHaveAttribute("data-tone", "warning");
            expect(screen.queryByTestId("execution-failed-reason")).toBeNull();
        });

        it("an executed settle stays the green Confirmed", () => {
            renderPanel({phase: "sent", kind: "settle", txHash: "H1", reread: "ok", batches: 0}, "EXECUTED");
            const panel = screen.getByTestId("action-sent");
            expect(panel).toHaveAttribute("data-tone", "success");
            expect(panel).toHaveTextContent("Confirmed");
            expect(panel).toHaveTextContent("Settled: the proposal passed and its actions ran.");
        });

        it("rejected and expired settles, a vote and a cancel stay as they are", () => {
            for (const [kind, status] of [["settle", "REJECTED"], ["settle", "EXPIRED"], ["vote", "EXECUTION_FAILED"], ["cancel", "CANCELLED"]] as const) {
                const {unmount} = render(
                    <ChakraProvider value={defaultSystem}>
                        <TxPanel state={{phase: "sent", kind, txHash: "H1", reread: "ok", batches: 0}} progress="" status={status} onRecheck={vi.fn()} />
                    </ChakraProvider>,
                );
                expect(screen.getByTestId("action-sent")).toHaveAttribute("data-tone", "success");
                unmount();
            }
        });
    });

    describe("a retry says it was a retry", () => {
        it("a retry that ran: RETRIED, the actions ran, still the green Confirmed", () => {
            renderPanel({phase: "sent", kind: "retry", txHash: "H1", reread: "ok", batches: 0}, "EXECUTED");
            const panel = screen.getByTestId("action-sent");
            expect(panel).toHaveAttribute("data-tone", "success");
            expect(panel).toHaveTextContent("Retried");
            expect(panel).toHaveTextContent("Retried: the actions ran.");
            expect(panel).not.toHaveTextContent("Settled");
        });

        it("a retry that failed again: RETRIED in the warning tone, retryable until the deadline, the reason", () => {
            renderPanel({phase: "sent", kind: "retry", txHash: "H1", reread: "ok", batches: 0}, "EXECUTION_FAILED", "message failed: insufficient funds");
            const panel = screen.getByTestId("action-sent");
            expect(panel).toHaveAttribute("data-tone", "warning");
            expect(panel).toHaveAttribute("data-kind", "execution-failed");
            expect(panel).toHaveTextContent("Retried");
            expect(panel).toHaveTextContent("The actions failed");
            expect(panel).toHaveTextContent("Retried: the actions failed again. They can be retried until the deadline.");
            expect(panel).not.toHaveTextContent("Settled");
            expect(screen.getByTestId("execution-failed-reason")).toBeInTheDocument();
        });

        it("a retry the chain turned into an expiry (sent at the deadline) reads as one", () => {
            renderPanel({phase: "sent", kind: "retry", txHash: "H1", reread: "ok", batches: 0}, "EXPIRED");
            const panel = screen.getByTestId("action-sent");
            expect(panel).toHaveTextContent("Marked as expired.");
            expect(panel).not.toHaveTextContent("Retried");
        });

        it("a plain settle still says Settled", () => {
            for (const [status, text] of [["EXECUTED", "Settled: the proposal passed and its actions ran."], ["EXECUTION_FAILED", "Settled: it passed, but its actions failed. They can be retried."]] as const) {
                const {unmount} = render(
                    <ChakraProvider value={defaultSystem}>
                        <TxPanel state={{phase: "sent", kind: "settle", txHash: "H1", reread: "ok", batches: 0}} progress="" status={status} onRecheck={vi.fn()} />
                    </ChakraProvider>,
                );
                expect(screen.getByTestId("action-sent")).toHaveTextContent(text);
                expect(screen.getByTestId("action-sent")).not.toHaveTextContent("Retried");
                unmount();
            }
        });
    });
});
