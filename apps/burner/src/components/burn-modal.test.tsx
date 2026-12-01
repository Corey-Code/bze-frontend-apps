import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";

// The modal reads the wallet, assets, balances and fee checks from hooks. Mock them to feed a
// wallet holding a few coins directly; no chain or wallet.
const COINS = Array.from({ length: 3 }, (_, i) => ({
    denom: `factory/bze1owner/coin${i}`,
    ticker: `COIN${i}`,
    name: `Coin ${i}`,
    decimals: 6,
    logo: "",
    amount: new BigNumber(1_000_000 * (i + 1)),
}));

vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: "bze1user" }) }));
vi.mock("@/components/ui/asset_logo", () => ({ AssetLogo: () => null }));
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
        useBZETx: () => ({ tx: vi.fn() }),
        useAssets: () => ({ getAsset: () => undefined, denomDecimals: () => 6 }),
        useBalances: () => ({ assetsBalances: COINS }),
        useBalance: (denom: string) => ({ balance: { denom, amount: new BigNumber(0) } }),
        useMaxSpendable: () => ({ inputValue: "0" }),
        useCanAffordTx: () => ({ canAfford: true, message: "" }),
    };
});

import { BurnModal } from "./burn-modal";

function openCoinPicker() {
    render(<BurnModal isOpen onClose={vi.fn()} />, {
        wrapper: ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>,
    });
    fireEvent.click(screen.getByRole("combobox"));

    return screen.getByRole("listbox", { hidden: true });
}

// A guard, not proof of the clipping fix: jsdom has no layout and BurnerDialog is mocked, so the
// clipping itself is never exercised here. It keeps the list's max height tied to the room the
// popper measured. The Burner dialog scrolls inside, so its positioner clips anything past the
// screen edge, and a list with a fixed 24rem height hid its last coins on short screens.
describe("BurnModal coin picker", () => {
    it("keeps the coin list's max height tied to --available-height", () => {
        const listbox = openCoinPicker();

        expect(getComputedStyle(listbox).maxHeight).toContain("var(--available-height");
    });
});
