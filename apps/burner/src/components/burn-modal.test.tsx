import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";

// The modal reads the wallet, assets, balances and fee checks from hooks. Mock them to feed a
// wallet holding many coins directly; no chain or wallet.
const COINS = Array.from({ length: 15 }, (_, i) => ({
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

describe("BurnModal coin picker", () => {
    it("lists every coin the wallet holds", () => {
        const listbox = openCoinPicker();

        const options = listbox.querySelectorAll('[role="option"]');
        expect(options).toHaveLength(COINS.length);
        for (const coin of COINS) {
            expect(listbox.textContent).toContain(`${coin.ticker} - `);
        }
    });

    it("caps the list to the room left on screen so the last coins stay reachable", () => {
        // The Burner dialog scrolls inside, so its positioner clips anything past the screen
        // edge: a fixed-height list would hide its last coins. The popper writes the room it
        // measured to --available-height; the list must never be taller than that.
        const listbox = openCoinPicker();

        expect(getComputedStyle(listbox).maxHeight).toContain("var(--available-height");
    });
});
