import {beforeEach, describe, expect, it, vi} from "vitest";
import {type ReactNode, useEffect} from "react";
import {render, screen, within} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import type {Asset} from "@bze/bze-ui-kit";
import {forbidNetwork} from "@bze/vitest-preset/no-network";

const T = "factory/bze1owner/upage";

const ASSET: Asset = {
    type: "factory", denom: T, decimals: 6, name: "Page", ticker: "PAGE", logo: "", stable: false, verified: false, supply: 1n,
};

// What the Stake section's blocks report once loaded: undefined = still loading (never reported).
let pool: boolean | undefined;
let programs: boolean | undefined;

vi.mock("@bze/bze-ui-kit", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@bze/bze-ui-kit")>()),
    useAsset: (denom: string) => ({asset: denom === T ? ASSET : undefined, isLoading: false}),
    useLiquidityPools: () => ({pools: []}),
    useAssetPrice: () => ({price: new BigNumber(0), change: 0, hasChange: false, hasPrice: false}),
}));

vi.mock("@/hooks/token-site/useTokenBrandKit", async () => {
    const {DEFAULT_DENOM_BRANDING} = await import("@bze/bze-ui-kit");
    return {useTokenBrandKit: () => DEFAULT_DENOM_BRANDING};
});
vi.mock("@/hooks/token-site/useEarnOpportunities", () => ({useEarnOpportunities: () => ({opportunities: []})}));
vi.mock("@/hooks/token-site/useTokenFeeMode", () => ({TokenFeeModeProvider: ({children}: { children: ReactNode }) => children}));
vi.mock("@/hooks/token-site/useTokenWallet", () => ({
    TokenWalletProvider: ({children}: { children: ReactNode }) => children,
    useTokenWallet: () => ({open: vi.fn()}),
}));

// The holders pool and the programs stand in for their real blocks (tested on their own): they
// report what exists the way the real ones do, once loaded.
vi.mock("./stake/holders-pool", () => ({
    HoldersPool: ({onPoolKnown}: { onPoolKnown?: (hasPool: boolean) => void }) => {
        useEffect(() => {
            if (pool !== undefined) onPoolKnown?.(pool);
        }, [onPoolKnown]);
        return null;
    },
}));
vi.mock("./stake/fixed-term-programs", () => ({
    FixedTermPrograms: ({onProgramsKnown}: { onProgramsKnown?: (hasRunning: boolean) => void }) => {
        useEffect(() => {
            if (programs !== undefined) onProgramsKnown?.(programs);
        }, [onProgramsKnown]);
        return null;
    },
}));

// The other sections have their own tests.
vi.mock("./activity", () => ({ActivitySnippet: () => null}));
vi.mock("./burn", () => ({BurnRaffle: () => null, BurnSection: () => null}));
vi.mock("./earn", () => ({EarnSection: () => null}));
vi.mock("./key-numbers", () => ({KeyNumbers: () => null}));
vi.mock("./site-footer", () => ({SiteFooter: () => null}));
vi.mock("./site-header", () => ({SiteHeader: () => null}));
vi.mock("./token-details", () => ({TokenDetails: () => null}));
vi.mock("./trade", () => ({TradeSection: () => null}));
vi.mock("./wallet", () => ({WalletDrawer: () => null}));

import {TokenSite} from "./token-site";

forbidNetwork();

const POOL_SENTENCE = "Stake in the holders pool to share every reward it pays out each day.";
const PROGRAM_SENTENCE = "Stake in a reward program to earn its rewards.";

function renderSite() {
    render(<TokenSite denom={T}/>, {
        wrapper: ({children}: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>,
    });
}

const hero = () => screen.getByRole("region", {name: "Page"});
const heroStake = () => within(hero()).queryByText("Stake PAGE");
const barStake = () => within(screen.getByTestId("phone-action-bar")).queryByText("Stake PAGE");
const stakeSection = () => document.getElementById("stake") as HTMLElement;

beforeEach(() => {
    pool = undefined;
    programs = undefined;
});

describe("TokenSite: Stake entry points", () => {
    it("hides Stake in the hero and the phone bar, and the section's intro, until it knows what exists", () => {
        renderSite();

        expect(within(hero()).getByText("Get PAGE")).toBeInTheDocument();
        expect(heroStake()).not.toBeInTheDocument();
        expect(barStake()).not.toBeInTheDocument();
        expect(stakeSection()).toHaveTextContent("Stake your PAGE");
        expect(stakeSection()).not.toHaveTextContent(POOL_SENTENCE);
    });

    it("keeps Stake hidden while the pool is known to be missing and the programs still load", () => {
        pool = false;
        renderSite();

        expect(heroStake()).not.toBeInTheDocument();
        expect(barStake()).not.toBeInTheDocument();
    });

    it("has no Stake and no intro for a token with neither a holders pool nor a running program", () => {
        pool = false;
        programs = false;
        renderSite();

        expect(heroStake()).not.toBeInTheDocument();
        expect(barStake()).not.toBeInTheDocument();
        expect(stakeSection()).not.toHaveTextContent(POOL_SENTENCE);
        expect(stakeSection()).not.toHaveTextContent(PROGRAM_SENTENCE);
    });

    it("offers Stake with a holders pool, and the section speaks of the pool", () => {
        pool = true;
        programs = false;
        renderSite();

        expect(heroStake()).toHaveAttribute("href", "#stake");
        expect(barStake()).toHaveAttribute("href", "#stake");
        expect(stakeSection()).toHaveTextContent(POOL_SENTENCE);
    });

    it("offers Stake with only a running reward program, and the section speaks of the programs", () => {
        pool = false;
        programs = true;
        renderSite();

        expect(heroStake()).toHaveAttribute("href", "#stake");
        expect(barStake()).toHaveAttribute("href", "#stake");
        expect(stakeSection()).toHaveTextContent(PROGRAM_SENTENCE);
        expect(stakeSection()).not.toHaveTextContent(POOL_SENTENCE);
    });
});
