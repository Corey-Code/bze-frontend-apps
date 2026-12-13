import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { WalletState } from "@interchain-kit/core";

// Drive the page purely off its data hook + wallet status; the child sections
// pull in price/wallet hooks of their own, so we stub them to markers and assert
// the page's compose-by-state logic (which sections show for which data).
const { useStakingDataMock, useChainMock } = vi.hoisted(() => ({
    useStakingDataMock: vi.fn(),
    useChainMock: vi.fn(),
}));

vi.mock("@/hooks/useNativeStakingData", () => ({
    useNativeStakingData: () => useStakingDataMock(),
}));
vi.mock("@interchain-kit/react", () => ({
    useChain: () => useChainMock(),
}));
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return { ...actual, useValidatorLogos: () => ({ logos: {} }) };
});

vi.mock("@/components/staking/overview", () => ({
    StakingOverview: ({ callout }: { callout?: ReactNode }) => <div data-testid="overview">{callout}</div>,
}));
vi.mock("@/components/governance/governance-callout", () => ({
    GovernanceCallout: () => <div data-testid="governance-callout" />,
}));
vi.mock("@/components/staking/validators-list", () => ({
    ValidatorsList: () => <div data-testid="validators-list" />,
}));
vi.mock("@/components/staking/my-validators", () => ({
    MyValidators: () => <div data-testid="my-validators" />,
}));
vi.mock("@/components/staking/delegate-modal", () => ({
    DelegateModal: () => null,
}));
vi.mock("@/components/staking/stake-link-handler", () => ({
    StakeLinkHandler: () => null,
}));
vi.mock("@/components/staking/unbonding-delegations", () => ({
    UnbondingDelegations: () => <div data-testid="unbonding" />,
}));

import StakingPage from "./page";

function renderPage() {
    return render(<StakingPage />, {
        wrapper: ({ children }: { children: ReactNode }) => (
            <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
        ),
    });
}

function fullData(overrides: Record<string, unknown> = {}) {
    return {
        stakingData: { averageApr: "10", unlockSeconds: 14 * 86400 },
        allValidators: [],
        myValidators: [],
        unbondingDelegations: [],
        unbondingValidators: [],
        uncheckedValidators: [],
        validatorRewards: [],
        ...overrides,
    };
}

beforeEach(() => {
    useStakingDataMock.mockReset();
    useChainMock.mockReset();
    // Connected by default; the loading test doesn't depend on wallet status.
    useChainMock.mockReturnValue({ status: WalletState.Connected });
});

describe("Staking page", () => {
    it("shows the hero and shimmer validator cards, not a spinner, until the first data load resolves", () => {
        useStakingDataMock.mockReturnValue({
            isLoading: true,
            fullData: undefined,
            reload: vi.fn(),
        });
        renderPage();

        // The hero renders at once; only the numbers wait, as shimmer rows.
        expect(screen.getByLabelText("Loading staking data")).toHaveAttribute("aria-busy", "true");
        expect(screen.getByTestId("overview")).toBeInTheDocument();
        expect(screen.getAllByTestId("validator-card-loading")).toHaveLength(6);
        expect(screen.getAllByTestId("shimmer").length).toBeGreaterThan(0);
        expect(screen.queryByText("Loading staking data...")).not.toBeInTheDocument();
        expect(document.querySelector(".chakra-spinner")).toBeNull();
        expect(screen.queryByTestId("validators-list")).not.toBeInTheDocument();
    });

    it("renders the overview, my-validators and the list once data has loaded", () => {
        useStakingDataMock.mockReturnValue({
            isLoading: false,
            reload: vi.fn(),
            fullData: fullData({
                allValidators: [{ operator_address: "v1" }],
                myValidators: [{ validator: { operator_address: "v1" } }],
            }),
        });
        renderPage();

        expect(screen.getByTestId("overview")).toBeInTheDocument();
        expect(screen.getByTestId("validators-list")).toBeInTheDocument();
        expect(screen.getByTestId("my-validators")).toBeInTheDocument();        // The governance banner goes into the overview, between its header and stat cards.
        expect(screen.getByTestId("overview")).toContainElement(screen.getByTestId("governance-callout"));
    });

    it("hides the list and my-validators sections when there is no data for them", () => {
        useStakingDataMock.mockReturnValue({
            isLoading: false,
            reload: vi.fn(),
            fullData: fullData(),
        });
        renderPage();

        expect(screen.getByTestId("overview")).toBeInTheDocument();
        expect(screen.queryByTestId("validators-list")).not.toBeInTheDocument();
        expect(screen.queryByTestId("my-validators")).not.toBeInTheDocument();
    });
});
