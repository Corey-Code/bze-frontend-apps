import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { WalletState } from "@interchain-kit/core";
import type { UnbondingDelegationSDKType, ValidatorSDKType } from "@bze/bzejs/cosmos/staking/v1beta1/staking";

// Stub the wallet, tx and fee hooks; keep the rest of ui-kit (text helpers, StatusPill, …) real.
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        useAssets: () => ({ nativeAsset: { denom: "ubze", ticker: "BZE", decimals: 6 } }),
        useSDKTx: () => ({ tx: vi.fn(), progressTrack: "" }),
        useCanAffordTx: () => ({ canAfford: true, message: "" }),
        useToast: () => ({ toast: { success: vi.fn(), error: vi.fn() } }),
        getChainNativeAssetDenom: () => "ubze",
    };
});
vi.mock("@interchain-kit/react", () => ({
    useChain: () => ({ address: "bze1me", status: WalletState.Connected, connect: vi.fn() }),
}));

import { UnbondingDelegations, UnbondingTag } from "./unbonding-delegations";

const wrapper = ({ children }: { children: ReactNode }) => (
    <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
);

// local fields, so the local-time text holds in any time zone
const NOW = new Date(2026, 11, 13, 12, 0).getTime();

const ubd = (completionTime: Date) => ({
    delegator_address: "bze1me",
    validator_address: "valA",
    entries: [{
        creation_height: "100",
        completion_time: completionTime.toISOString(),
        initial_balance: "1000000",
        balance: "1000000",
    }],
}) as unknown as UnbondingDelegationSDKType;

const VALIDATOR = {
    operator_address: "valA",
    jailed: false,
    description: { moniker: "Alpha" },
} as unknown as ValidatorSDKType;

const renderSection = (completionTime: Date) => render(
    <UnbondingDelegations
        unbondingDelegations={[ubd(completionTime)]}
        allValidators={[VALIDATOR]}
        logos={{}}
        clock={() => NOW}
    />,
    { wrapper },
);

describe("UnbondingDelegations", () => {
    // a testnet's unbonding can be an hour: it used to read "1d left" and only the date
    it("shows the time left in minutes and the completion date with its time", () => {
        renderSection(new Date(2026, 11, 13, 12, 45));

        expect(screen.getByText("45 min left")).toHaveAttribute("data-tone", "warning");
        expect(screen.getByText("Completes 13 Dec, 12:45")).toBeInTheDocument();
    });

    it("shows the time left in days for a long unbonding", () => {
        renderSection(new Date(2026, 11, 16, 18, 30));

        expect(screen.getByText("3d left")).toBeInTheDocument();
        expect(screen.getByText("Completes 16 Dec, 18:30")).toBeInTheDocument();
    });
});

describe("UnbondingTag", () => {
    it("shows the time left in the amber warning tone while unbonding", () => {
        render(<UnbondingTag completed={false} secondsLeft={12 * 86400 + 3600} />, { wrapper });

        const tag = screen.getByTestId("status-pill");
        expect(tag).toHaveTextContent("12d left");
        expect(tag).toHaveAttribute("data-tone", "warning");
    });

    it("shows hours and minutes under a day", () => {
        render(<UnbondingTag completed={false} secondsLeft={5 * 3600 + 120} />, { wrapper });
        expect(screen.getByTestId("status-pill")).toHaveTextContent("5h left");
    });

    it("shows Ready in the success tone once complete", () => {
        render(<UnbondingTag completed secondsLeft={0} />, { wrapper });

        const tag = screen.getByTestId("status-pill");
        expect(tag).toHaveTextContent("Ready");
        expect(tag).toHaveAttribute("data-tone", "success");
    });
});
