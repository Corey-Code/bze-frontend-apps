import {beforeEach, describe, expect, it, vi} from "vitest";
import type {ReactNode} from "react";
import {render, screen} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import {type Asset, DEFAULT_DENOM_BRANDING} from "@bze/bze-ui-kit";

// 0 on mainnet, the ribbon's 28 px on testnet; per test.
let ribbon = 0;
vi.mock("@bze/bze-ui-kit", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@bze/bze-ui-kit")>()),
    testnetRibbonHeight: () => ribbon,
}));

vi.mock("@/hooks/token-site/useTokenWallet", () => ({useTokenWallet: () => ({open: vi.fn()})}));

import {TokenSiteTheme} from "./kit";
import {PhoneActionBar, phoneActionBarSpace} from "./phone-action-bar";

const ASSET: Asset = {
    type: "factory", denom: "factory/bze1owner/upage", decimals: 6, name: "Page", ticker: "PAGE", logo: "", stable: false, verified: false, supply: 1n,
};

// The bar's computed `bottom` in px ("0" and "0px" both read as 0).
const barBottom = () => parseFloat(getComputedStyle(screen.getByTestId("phone-action-bar")).bottom);

function renderBar(hasStake = true) {
    render(<PhoneActionBar asset={ASSET} hasStake={hasStake}/>, {
        wrapper: ({children}: { children: ReactNode }) => (
            <ChakraProvider value={defaultSystem}><TokenSiteTheme kit={DEFAULT_DENOM_BRANDING}>{children}</TokenSiteTheme></ChakraProvider>
        ),
    });
}

beforeEach(() => {
    ribbon = 0;
});

describe("PhoneActionBar", () => {
    it("sits at the very bottom on mainnet", () => {
        renderBar();

        expect(screen.getByTestId("phone-action-bar")).toHaveStyle({position: "fixed"});
        expect(barBottom()).toBe(0);
        expect(phoneActionBarSpace()).toBe("96px");
    });

    it("sits on top of the testnet ribbon on testnet, and the page leaves room for both", () => {
        ribbon = 28;
        renderBar();

        expect(screen.getByTestId("phone-action-bar")).toHaveStyle({position: "fixed"});
        expect(barBottom()).toBe(28);
        expect(phoneActionBarSpace()).toBe("124px");
    });

    it("shows Stake only when there is something to stake in", () => {
        renderBar(false);

        expect(screen.getByRole("button", {name: "Get PAGE"})).toBeInTheDocument();
        expect(screen.queryByRole("link", {name: "Stake PAGE"})).not.toBeInTheDocument();
    });
});
