import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";

// One wizard screen: the "You will pay" panel beside the Review step. The fee engine is mocked
// (a 0.004 BZE gas-table ceiling); the Review step simulates the real fee.
const { payment } = vi.hoisted(() => ({ payment: { current: {} as Record<string, unknown> } }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/useNavigation", () => ({ useNavigation: () => ({ navigate: vi.fn() }) }));
vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: "bze1me" }) }));
vi.mock("@/hooks/useFeePayment", () => ({ useFeePayment: () => payment.current }));
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    const assets: Record<string, { denom: string; ticker: string; decimals: number; logo: string }> = {
        ubze: { denom: "ubze", ticker: "BZE", decimals: 6, logo: "" },
        utok: { denom: "utok", ticker: "TOK", decimals: 6, logo: "" },
    };
    return {
        ...actual,
        useAsset: (denom: string) => ({ asset: assets[denom], isLoading: false }),
        useAssetPrice: () => ({ hasPrice: false, uAmountUsdValue: () => new BigNumber(0) }),
        useBalance: () => ({ balance: { denom: "ubze", amount: new BigNumber("3000000") }, isLoading: false }),
        TokenLogo: () => <span />,
    };
});

import { GuidedForm } from "./guided-form";
import { PayPanel } from "./pay-panel";
import { ReviewStep } from "./review-step";
import type { StepState } from "./use-guided-steps";

const FEE = { denom: "ubze", amount: "25000000000" };
const ROWS = [{ label: "Creation fee", coin: FEE }];
const MSGS = [{ typeUrl: "/bze.tradebin.MsgCreateMarket", value: { creator: "bze1me" } }];
const wrapper = ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>;

const screenWith = (state: StepState, simulateFee: ReturnType<typeof vi.fn>) => (
    <GuidedForm title="Create a market" aside={<PayPanel rows={ROWS} moduleFee={FEE} txKind="create-market" />}>
        <ReviewStep
            number={2}
            total={2}
            state={state}
            leaves={ROWS}
            moduleFee={FEE}
            txKind="create-market"
            gets={[]}
            submitLabel="Create market"
            onSubmit={vi.fn()}
            buildMessages={() => MSGS}
            simulateFee={simulateFee}
        />
    </GuidedForm>
);

const panel = () => within(screen.getByRole("region", { name: "You will pay" }));
const review = () => within(screen.getByRole("region", { name: "You pay" }));

beforeEach(() => {
    payment.current = {
        isLoading: false,
        isAltSelected: false,
        altBalanceDisplay: new BigNumber(0),
        method: "native",
        canPayFee: true,
        gasFee: { denom: "ubze", amount: new BigNumber(4000), displayAmount: new BigNumber("0.004"), ticker: "BZE", isNative: true, isLoading: false, asset: { denom: "ubze", ticker: "BZE", decimals: 6 } },
    };
});

describe("one network fee per wizard screen", () => {
    it("labels the gas-table fee as a ceiling, in the row and the total, before the Review step", () => {
        const simulateFee = vi.fn();
        render(screenWith("todo", simulateFee), { wrapper });
        expect(panel().getByText("up to 0.004 BZE")).toBeInTheDocument();
        expect(panel().getByTestId("pay-total")).toHaveTextContent("up to 25,000.004 BZE");
        expect(simulateFee).not.toHaveBeenCalled();
    });

    it("shows the Review step's simulated fee in the panel too, and back to the ceiling once Review is left", async () => {
        const simulateFee = vi.fn().mockResolvedValue({ amount: [{ denom: "ubze", amount: "1110" }], gas: "111000" });
        const { rerender } = render(screenWith("active", simulateFee), { wrapper });

        expect(await review().findByText("≈ 0.00111 BZE")).toBeInTheDocument();
        expect(await panel().findByText("≈ 0.00111 BZE")).toBeInTheDocument();
        expect(panel().getByTestId("pay-total")).toHaveTextContent("≈ 25,000.001 BZE");
        expect(screen.queryByText(/up to/)).not.toBeInTheDocument();
        expect(simulateFee).toHaveBeenCalledTimes(1);

        rerender(screenWith("todo", simulateFee));
        expect(await panel().findByText("up to 0.004 BZE")).toBeInTheDocument();
        expect(panel().getByTestId("pay-total")).toHaveTextContent("up to 25,000.004 BZE");
        expect(screen.queryByText("≈ 0.00111 BZE")).not.toBeInTheDocument();
    });

    it("keeps the ceiling on both sides when the simulation fails", async () => {
        const simulateFee = vi.fn().mockRejectedValue(new Error("no"));
        render(screenWith("active", simulateFee), { wrapper });
        await vi.waitFor(() => expect(simulateFee).toHaveBeenCalledTimes(1));
        expect(review().getByText("up to 0.004 BZE")).toBeInTheDocument();
        expect(panel().getByText("up to 0.004 BZE")).toBeInTheDocument();
        expect(panel().getByTestId("pay-total")).toHaveTextContent("up to 25,000.004 BZE");
    });
});
