import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";

// The wallet, the assets and the gas engine are mocked: a 0.0045 BZE gas-table fee.
vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: "bze1me" }) }));
vi.mock("@/components/ui/dialog", () => ({ DexDialog: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/ui/staking/staking-table", () => ({ RewardKindTag: () => <span /> }));
vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...(await importActual<typeof import("@bze/bze-ui-kit")>()),
    useBZETx: () => ({ tx: vi.fn(), progressTrack: "" }),
    useToast: () => ({ toast: { error: vi.fn() } }),
    useAssets: () => ({ denomTicker: () => "BZE", denomDecimals: () => 6 }),
    useAssetsValue: () => ({ denomUsdValue: () => new BigNumber(0) }),
    useCanAffordTx: () => ({
        canAfford: true,
        message: "",
        isLoading: false,
        gasFee: { denom: "ubze", amount: new BigNumber(4500), displayAmount: new BigNumber("0.0045"), ticker: "BZE", isLoading: false },
    }),
}));

import { ClaimPickerModal } from "./claim-picker-modal";
import type { StakingRow } from "@/lib/staking-list";

const row = {
    id: "simple-0014",
    name: "BZE",
    kind: "simple",
    position: { pending: [{ denom: "ubze", amount: "1000000" }] },
    source: { kind: "simple", reward: { reward_id: "0014" } },
} as unknown as StakingRow;

describe("ClaimPickerModal", () => {
    it("labels the gas-table fee as a ceiling", () => {
        render(<ClaimPickerModal rows={[row]} onClose={vi.fn()} onDone={vi.fn()} />, {
            wrapper: ({ children }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>,
        });
        expect(screen.getByText("Fee up to 0.0045 BZE")).toBeInTheDocument();
    });
});
