import {beforeEach, describe, expect, it, vi} from "vitest";
import {type ReactNode, useEffect} from "react";
import {render, screen, waitFor} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import {WalletState} from "@interchain-kit/core";
import BigNumber from "bignumber.js";
import type {Asset, DenomBranding} from "@bze/bze-ui-kit";
import {forbidNetwork} from "@bze/vitest-preset/no-network";

// The page's data comes from ui-kit hooks and queries; each is mocked.
const useAsset = vi.fn();
const getDenomBranding = vi.fn();
const getFactoryDenomAuthority = vi.fn();
const useDenomConfig = vi.fn();
const PRICED_WITH_MARKET = {price: new BigNumber("0.0412"), change: -1.5, hasChange: true, hasPrice: true};
const useAssetPrice = vi.fn();
let pools: { base: string; quote: string }[] = [];
const preferredFeeDenom = "ubze";
const updatePreferredFeeDenom = vi.fn();
const setPageFeeDenom = vi.fn();
vi.mock("@bze/bze-ui-kit", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@bze/bze-ui-kit")>()),
    // the page's fee override: set while mounted, cleared on leaving (like the real hook)
    usePageFeeDenom: (denom?: string) => {
        useEffect(() => {
            if (!denom) return;
            setPageFeeDenom(denom);
            return () => setPageFeeDenom(undefined);
        }, [denom]);
    },
    useAsset: (denom: string) => useAsset(denom),
    getDenomBranding: (denom: string) => getDenomBranding(denom),
    getFactoryDenomAuthority: (denom: string) => getFactoryDenomAuthority(denom),
    useDenomConfig: (denom: string) => useDenomConfig(denom),
    useAssetPrice: (denom: string) => useAssetPrice(denom),
    useBalance: (denom: string) => ({balance: {denom, amount: new BigNumber(0)}}),
    useFeeTokens: () => ({isLoading: false, nativeDenom: "ubze", isValidFeeDenom: () => true}),
    useSettings: () => ({feeDenom: preferredFeeDenom, updatePreferredFeeDenom}),
    useLiquidityPools: () => ({pools, isLoading: true}),
}));

vi.mock("@interchain-kit/react", () => ({
    useChain: () => ({status: WalletState.Disconnected, connect: vi.fn()}),
}));

const useDenomParam = vi.fn();
const navigate = vi.fn();
vi.mock("@/hooks/useNavigation", () => ({
    useDenomParam: () => useDenomParam(),
    useNavigation: () => ({navigate}),
}));

let colorMode: "light" | "dark" = "light";
vi.mock("@/components/ui/color-mode", () => ({
    useColorMode: () => ({colorMode, setColorMode: vi.fn(), toggleColorMode: vi.fn()}),
}));

// Sections with data of their own, covered by their own tests.
vi.mock("@/components/token-site/key-numbers", () => ({KeyNumbers: () => <div data-testid="key-numbers"/>}));
// The token has a holders pool, so the hero and the phone bar offer Stake.
vi.mock("@/components/token-site/stake/holders-pool", () => ({
    HoldersPool: ({onPoolKnown}: { onPoolKnown?: (hasPool: boolean) => void }) => {
        useEffect(() => {
            onPoolKnown?.(true);
        }, [onPoolKnown]);
        return <div data-testid="holders-pool"/>;
    },
}));
vi.mock("@/components/token-site/stake/fixed-term-programs", () => ({FixedTermPrograms: () => <div data-testid="fixed-term-programs"/>}));
vi.mock("@/components/token-site/burn/burn-section", () => ({BurnSection: () => <div data-testid="burn-section"/>}));
vi.mock("@/components/token-site/trade/trade-section", () => ({TradeSection: () => <div data-testid="trade-section"/>}));
vi.mock("@/components/token-site/activity/activity-snippet", () => ({ActivitySnippet: () => <div data-testid="activity-snippet"/>}));
vi.mock("@/components/token-site/earn/earn-section", () => ({
    EarnSection: ({opportunities}: { opportunities: unknown[] }) => (opportunities.length > 0 ? <div data-testid="earn-section"/> : null),
}));
vi.mock("@/components/ui/navigation/navbar", () => ({TopNavBar: () => <nav aria-label="BeeZee top bar"/>}));
let opportunities: unknown[] = [];
vi.mock("@/hooks/token-site/useEarnOpportunities", () => ({
    useEarnOpportunities: () => ({opportunities, isLoading: false}),
}));

import TokenPage from "./page";

forbidNetwork();

const KIT: DenomBranding = {
    font: "roboto",
    light: {background: "#FFFFFF", text: "#000000", primary: "#123456", secondary: "#654321"},
    dark: {background: "#0A0A0A", text: "#FAFAFA", primary: "#ABCDEF", secondary: "#FEDCBA"},
};

function makeAsset(denom: string, extra: Partial<Asset> = {}): Asset {
    return {
        type: "factory", denom, decimals: 6, name: "Brand Token", ticker: "BRAND", logo: "", stable: false,
        verified: true, supply: 1_000_000n, description: "The brand's own token.", ...extra,
    };
}

function renderPage(denom: string, asset: Asset | null = makeAsset(denom)) {
    useDenomParam.mockReturnValue(denom);
    useAsset.mockReturnValue({asset: asset ?? undefined, isLoading: false});

    return render(<TokenPage/>, {
        wrapper: ({children}: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>,
    });
}

const site = () => screen.getByTestId("token-site");
/** A `--ts-*` value of one palette: both sit on the element, CSS picks one by the colour-mode class. */
const siteVar = (name: string, mode: "light" | "dark" = "light") => site().style.getPropertyValue(name.replace(/^--ts-/, `--ts-${mode}-`));

beforeEach(() => {
    colorMode = "light";
    pools = [];
    opportunities = [];
    useAsset.mockReset();
    getDenomBranding.mockReset();
    useDenomConfig.mockReset().mockReturnValue(undefined);
    getFactoryDenomAuthority.mockReset().mockResolvedValue({admin: "", mintable: false});
    useDenomParam.mockReset();
    updatePreferredFeeDenom.mockReset();
    setPageFeeDenom.mockReset();
    useAssetPrice.mockReset().mockReturnValue(PRICED_WITH_MARKET);
});

// Kits are cached per denom for a few minutes, so every test uses its own denom.
describe("Communities token page", () => {
    it("draws the site in the token's kit for the light colour mode", async () => {
        getDenomBranding.mockResolvedValue(KIT);
        renderPage("factory/bze1owner/ulight");

        expect(await screen.findByRole("heading", {level: 1, name: "Brand Token"})).toBeInTheDocument();
        expect(siteVar("--ts-bg")).toBe("#FFFFFF");
        expect(siteVar("--ts-pri")).toBe("#123456");
        expect(siteVar("--ts-font")).toBe("'Roboto', system-ui, sans-serif");
    });

    it("carries the kit's dark palette next to the light one", async () => {
        colorMode = "dark";
        getDenomBranding.mockResolvedValue(KIT);
        renderPage("factory/bze1owner/udark");

        await screen.findByRole("heading", {level: 1, name: "Brand Token"});
        expect(siteVar("--ts-bg", "dark")).toBe("#0A0A0A");
        expect(siteVar("--ts-pri", "dark")).toBe("#ABCDEF");
        expect(siteVar("--ts-bg", "light")).toBe("#FFFFFF");
    });

    it("draws a token without a kit in the default kit", async () => {
        getDenomBranding.mockResolvedValue(null);
        renderPage("factory/bze1owner/unokit");

        await screen.findByRole("heading", {level: 1, name: "Brand Token"});
        expect(siteVar("--ts-pri")).toBe("#D97706");
    });

    it("still renders, in the default kit, when the branding query fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        getDenomBranding.mockRejectedValue(new Error("501 Not Implemented"));
        renderPage("factory/bze1owner/uold");

        await screen.findByRole("heading", {level: 1, name: "Brand Token"});
        expect(siteVar("--ts-pri")).toBe("#D97706");
    });

    it("shows the hero, key numbers, sections, details and footer with no BeeZee chrome", async () => {
        getDenomBranding.mockResolvedValue(KIT);
        renderPage("factory/bze1owner/ufull");

        await screen.findByRole("heading", {level: 1, name: "Brand Token"});
        expect(screen.getByText("The brand's own token.")).toBeInTheDocument();
        expect(screen.getByText("Verified")).toBeInTheDocument();
        expect(screen.getByText("$0.0412")).toBeInTheDocument();
        expect(screen.getByTestId("token-site-change")).toHaveTextContent("−1.50% today");
        expect(screen.getAllByRole("button", {name: "Get BRAND"}).length).toBeGreaterThan(0);
        // Hero and phone bar both scroll to the Stake section.
        for (const link of await screen.findAllByRole("link", {name: "Stake BRAND"})) {
            expect(link).toHaveAttribute("href", "#stake");
        }
        expect(screen.getByTestId("key-numbers")).toBeInTheDocument();
        expect(screen.getByTestId("holders-pool")).toBeInTheDocument();
        expect(screen.getByTestId("fixed-term-programs")).toBeInTheDocument();
        expect(screen.getByTestId("burn-section")).toBeInTheDocument();
        expect(screen.getByText("factory/bze1owner/ufull")).toBeInTheDocument();
        await waitFor(() => expect(screen.getByTestId("supply-control")).toHaveTextContent("Admin renounced"));

        expect(screen.queryAllByAltText("BeeZee Communities")).toHaveLength(0);
        expect(screen.queryByTestId("app-header")).not.toBeInTheDocument();
        expect(screen.queryByText(/directory/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/BZE/)).not.toBeInTheDocument();
        expect(screen.queryByText("Runs on BeeZee")).not.toBeInTheDocument();
    });

    it("shows the price but no 24h change when no order-book market has the token", async () => {
        useAssetPrice.mockReturnValue({price: new BigNumber("0.0412"), change: 0, hasChange: false, hasPrice: true});
        getDenomBranding.mockResolvedValue(KIT);
        renderPage("factory/bze1owner/unomarket");

        await screen.findByRole("heading", {level: 1, name: "Brand Token"});
        expect(screen.getByText("$0.0412")).toBeInTheDocument();
        expect(screen.queryByTestId("token-site-change")).not.toBeInTheDocument();
        expect(screen.queryByText(/today/)).not.toBeInTheDocument();
    });

    it("pays network fees in an eligible token on its page, without touching the saved fee token, and drops it once the page is left", async () => {
        getDenomBranding.mockResolvedValue(KIT);
        const {unmount} = renderPage("factory/bze1owner/ufees");

        await screen.findByRole("heading", {level: 1, name: "Brand Token"});
        // the fee mode is set from an effect after the page commits: wait for it
        await waitFor(() => expect(setPageFeeDenom).toHaveBeenLastCalledWith("factory/bze1owner/ufees"));

        unmount();
        expect(setPageFeeDenom).toHaveBeenLastCalledWith(undefined);
        expect(updatePreferredFeeDenom).not.toHaveBeenCalled();
    });

    it("links the Activity snippet from the header and shows it right before the token details", async () => {
        getDenomBranding.mockResolvedValue(KIT);
        renderPage("factory/bze1owner/uactivity");

        await screen.findByRole("heading", {level: 1, name: "Brand Token"});
        const links = [...document.querySelectorAll("header nav")][0].querySelectorAll("a");
        expect([...links].map((a) => a.textContent)).toEqual(["Stake", "Burn", "Activity", "Token"]);
        expect(document.querySelector('header a[href="#activity"]')).toHaveTextContent("Activity");

        const snippet = screen.getByTestId("activity-snippet");
        const details = document.getElementById("details");
        expect(details).not.toBeNull();
        expect(snippet.compareDocumentPosition(details!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(snippet.nextElementSibling).toBe(details);
    });

    it("links the Trade section only while the token sits in a pool", async () => {
        getDenomBranding.mockResolvedValue(KIT);
        const {unmount} = renderPage("factory/bze1owner/ufull");

        await screen.findByRole("heading", {level: 1, name: "Brand Token"});
        // The header's links sit in a nav jsdom treats as hidden (phone width), so look them up directly.
        expect(document.querySelector('header a[href="#trade"]')).toBeNull();
        unmount();

        pools = [{base: "factory/bze1owner/ufull", quote: "ubze"}];
        renderPage("factory/bze1owner/ufull");

        await screen.findByRole("heading", {level: 1, name: "Brand Token"});
        expect(document.querySelector('header a[href="#trade"]')).toHaveTextContent("Trade");
        expect(screen.getByTestId("trade-section")).toBeInTheDocument();
    });

    it("links the Earn section only while another token's staking pays this one", async () => {
        getDenomBranding.mockResolvedValue(KIT);
        const {unmount} = renderPage("factory/bze1owner/ufull");

        await screen.findByRole("heading", {level: 1, name: "Brand Token"});
        expect(document.querySelector('header a[href="#earn"]')).toBeNull();
        expect(screen.queryByTestId("earn-section")).not.toBeInTheDocument();
        unmount();

        opportunities = [{kind: "pool"}];
        renderPage("factory/bze1owner/ufull");

        await screen.findByRole("heading", {level: 1, name: "Brand Token"});
        expect(document.querySelector('header a[href="#earn"]')).toHaveTextContent("Earn");
        expect(screen.getByTestId("earn-section")).toBeInTheDocument();
    });

    it("opens the wallet drawer from the hero's and the phone bar's Get buttons", async () => {
        const user = userEvent.setup();
        getDenomBranding.mockResolvedValue(KIT);
        renderPage("factory/bze1owner/uwallet");

        await screen.findByRole("heading", {level: 1, name: "Brand Token"});
        const getButtons = screen.getAllByRole("button", {name: "Get BRAND"});
        expect(getButtons).toHaveLength(2);

        for (const button of getButtons) {
            await user.click(button);
            expect(screen.getByRole("dialog", {name: "Your Brand Token wallet"})).toBeInTheDocument();
            expect(screen.getByTestId("wallet-connect-prompt")).toBeInTheDocument();

            await user.keyboard("{Escape}");
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        }
    });

    it("shows the admin of a token that still has one", async () => {
        getDenomBranding.mockResolvedValue(KIT);
        getFactoryDenomAuthority.mockResolvedValue({admin: "bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l", mintable: true});
        renderPage("factory/bze1owner/uadmin");

        await waitFor(() => expect(screen.getByTestId("supply-control")).toHaveTextContent(/^Admin bze1z3/));
    });

    it("says minting is off when the admin stays but disabled minting", async () => {
        getDenomBranding.mockResolvedValue(KIT);
        getFactoryDenomAuthority.mockResolvedValue({admin: "bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l", mintable: false});
        renderPage("factory/bze1owner/uadmin");

        await waitFor(() => expect(screen.getByTestId("supply-control")).toHaveTextContent(/^Minting off, admin bze1z3/));
    });

    it("shows not found for a denom that isn't a factory token", () => {
        renderPage("ubze", makeAsset("ubze", {type: "native"}));

        expect(screen.getByTestId("not-found-card")).toBeInTheDocument();
        expect(screen.getByText("Token not found")).toBeInTheDocument();
        expect(screen.getByRole("link", {name: /Browse all tokens/})).toHaveAttribute("href", "/");
        expect(getDenomBranding).not.toHaveBeenCalled();
    });

    it("shows not found for an unknown denom", () => {
        renderPage("factory/bze1owner/umissing", null);

        expect(screen.getByRole("navigation", {name: "BeeZee top bar"})).toBeInTheDocument();
        expect(screen.getByTestId("not-found-card")).toBeInTheDocument();
        expect(screen.getByText("Token not found")).toBeInTheDocument();
        expect(screen.getByText("We couldn't find one for this link. It may be on mainnet or testnet only.")).toBeInTheDocument();
        expect(screen.getByRole("link", {name: /Browse all tokens/})).toHaveAttribute("href", "/");
        expect(screen.queryByTestId("token-site")).not.toBeInTheDocument();
    });

    it("keeps showing a known token while the wallet balances reload", async () => {
        getDenomBranding.mockResolvedValue(KIT);
        useDenomParam.mockReturnValue("factory/bze1owner/ureload");
        useAsset.mockReturnValue({asset: makeAsset("factory/bze1owner/ureload"), isLoading: true});
        render(<ChakraProvider value={defaultSystem}><TokenPage/></ChakraProvider>);

        expect(await screen.findByRole("heading", {level: 1, name: "Brand Token"})).toBeInTheDocument();
        expect(screen.queryByTestId("token-site-loading")).not.toBeInTheDocument();
        expect(screen.queryByText("Token not found")).not.toBeInTheDocument();
    });

    it("shows the loading state while the assets load", () => {
        useDenomParam.mockReturnValue("factory/bze1owner/uslow");
        useAsset.mockReturnValue({asset: undefined, isLoading: true});
        render(<ChakraProvider value={defaultSystem}><TokenPage/></ChakraProvider>);

        expect(screen.getByTestId("token-site-loading")).toBeInTheDocument();
        expect(screen.queryByTestId("not-found-card")).not.toBeInTheDocument();
        expect(screen.queryByText("Token not found")).not.toBeInTheDocument();
        expect(screen.queryByRole("navigation", {name: "BeeZee top bar"})).not.toBeInTheDocument();
    });
});
