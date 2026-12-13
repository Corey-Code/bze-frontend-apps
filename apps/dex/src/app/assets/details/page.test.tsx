import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import { getCommunitiesApp, getExplorerBaseURL, getFactoryApp, type Asset, type BlockedIbcInbound } from "@bze/bze-ui-kit";

// The details page reads the asset, its price, the toast helper and the chain's IBC
// inbound block list from ui-kit. Those hooks are fed directly; the notice lookup
// (getLegacyAssetNotice + LEGACY_ASSET_NOTICES) and the notice box stay real.
const { useAssetMock, useBlockedIbcInboundMock, useAssetPriceMock } = vi.hoisted(() => ({
    useAssetMock: vi.fn(),
    useBlockedIbcInboundMock: vi.fn(),
    useAssetPriceMock: vi.fn(),
}));

// A priced token with an order-book market, unless a test says otherwise.
const PRICED_WITH_MARKET = { price: new BigNumber(2), change: 1.5, hasChange: true, hasPrice: true, isLoading: false };

vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        useAsset: () => useAssetMock(),
        useAssetPrice: () => useAssetPriceMock(),
        useToast: () => ({ toast: { success: vi.fn(), error: vi.fn() } }),
        useBlockedIbcInbound: () => useBlockedIbcInboundMock(),
    };
});

vi.mock("@/hooks/useNavigation", () => ({
    useNavigationWithParams: () => ({ toAssetsPage: vi.fn(), denomParam: "denom-from-url" }),
    assetPagePath: (denom: string) => `/assets/details?denom=${denom}`,
}));

// The details card pulls markets, pools and supply; it is not what this test is about.
vi.mock("@/components/ui/assets/asset-details", () => ({ AssetDetails: () => null }));

import AssetDetailsPage from "./page";

const USDC_N: Asset = {
    type: "IBC",
    denom: "ibc/6490A7EAB61059BFC1CDDEB05917DD70BDF3A611654162A1A47DB930D40D8AF4",
    decimals: 6,
    name: "USDC",
    ticker: "USDC.n",
    logo: "",
    stable: true,
    verified: true,
    supply: BigInt(1000),
    IBCData: {
        chain: { channelId: "channel-3" },
        counterparty: { chainName: "noble", chainPrettyName: "Noble", channelId: "channel-95", baseDenom: "uusdc" },
    },
};

const BZE: Asset = { ...USDC_N, type: "Native", denom: "ubze", name: "BeeZee", ticker: "BZE", IBCData: undefined };

const NOBLE_BLOCK: BlockedIbcInbound[] = [{ channelId: "channel-3", baseDenom: "uusdc" }];

const NOTICE = /Circle is retiring/;

function renderPage() {
    return render(<AssetDetailsPage />, {
        wrapper: ({ children }: { children: ReactNode }) => (
            <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
        ),
    });
}

beforeEach(() => {
    useAssetPriceMock.mockReset().mockReturnValue(PRICED_WITH_MARKET);
});

describe("asset details page — legacy asset notice", () => {
    beforeEach(() => {
        useAssetMock.mockReset();
        useBlockedIbcInboundMock.mockReset();
    });

    it("explains the USDC.n wind-down while the chain blocks its deposits", () => {
        useAssetMock.mockReturnValue({ asset: USDC_N, isLoading: false });
        useBlockedIbcInboundMock.mockReturnValue(NOBLE_BLOCK);

        renderPage();

        expect(screen.getByText("USDC.n is being retired")).toBeInTheDocument();
        expect(screen.getByText(NOTICE)).toBeInTheDocument();
    });

    it("shows no notice before the block is live", () => {
        useAssetMock.mockReturnValue({ asset: USDC_N, isLoading: false });
        useBlockedIbcInboundMock.mockReturnValue([]);

        renderPage();

        expect(screen.getByText("USDC.n")).toBeInTheDocument();
        expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    });

    it("shows no notice when the params query failed", () => {
        useAssetMock.mockReturnValue({ asset: USDC_N, isLoading: false });
        useBlockedIbcInboundMock.mockReturnValue(undefined);

        renderPage();

        expect(screen.getByText("USDC.n")).toBeInTheDocument();
        expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    });

    it("shows no notice on other assets", () => {
        useAssetMock.mockReturnValue({ asset: BZE, isLoading: false });
        useBlockedIbcInboundMock.mockReturnValue(NOBLE_BLOCK);

        renderPage();

        expect(screen.getByText("BeeZee")).toBeInTheDocument();
        expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    });
});

describe("asset details page — halted asset", () => {
    beforeEach(() => {
        useAssetMock.mockReset();
        useBlockedIbcInboundMock.mockReset().mockReturnValue([]);
    });

    it("badges a governance-halted asset and explains which exits stay open", () => {
        useAssetMock.mockReturnValue({ asset: { ...BZE, ticker: "HALT", name: "Halted", halted: true }, isLoading: false });

        renderPage();

        expect(screen.getByText("Trading halted")).toBeInTheDocument();
        expect(screen.getByText("HALT is no longer tradeable on BZE")).toBeInTheDocument();
        expect(screen.getByText(/You can still cancel your open orders, remove your liquidity/)).toBeInTheDocument();
    });

    it("shows neither badge nor notice for a tradeable asset", () => {
        useAssetMock.mockReturnValue({ asset: BZE, isLoading: false });

        renderPage();

        expect(screen.queryByText("Trading halted")).toBeNull();
        expect(screen.queryByText(/no longer tradeable/)).toBeNull();
    });
});

describe("asset details page — explorer link", () => {
    beforeEach(() => {
        useAssetMock.mockReset();
        useBlockedIbcInboundMock.mockReset().mockReturnValue([]);
    });

    it.each([
        ["native", BZE, "ubze"],
        ["IBC", USDC_N, "ibc%2F6490A7EAB61059BFC1CDDEB05917DD70BDF3A611654162A1A47DB930D40D8AF4"],
        ["factory", { ...BZE, type: "Factory", denom: "factory/bze1abc/uhoney" }, "factory%2Fbze1abc%2Fuhoney"],
    ])("opens the %s asset's explorer token page in a new tab", (_kind, asset, encoded) => {
        useAssetMock.mockReturnValue({ asset, isLoading: false });

        renderPage();

        const link = screen.getByRole("link", { name: /Explorer/ });
        expect(link).toHaveAttribute("href", `${getExplorerBaseURL()}/tokens/${encoded}`);
        expect(link).toHaveAttribute("target", "_blank");
    });
});

describe("asset details page — logo", () => {
    beforeEach(() => {
        useAssetMock.mockReset().mockReturnValue({ asset: { ...BZE, logo: "/images/bze.svg" }, isLoading: false });
        useBlockedIbcInboundMock.mockReset().mockReturnValue([]);
    });

    it("draws the logo at 48px in the middle of its 56px ring", () => {
        renderPage();

        const tile = screen.getByAltText("BZE token logo").parentElement!;
        const ring = tile.parentElement!;
        expect(getComputedStyle(tile).width).toBe("48px");
        expect(getComputedStyle(tile).height).toBe("48px");
        expect(getComputedStyle(ring).width).toBe("56px");
        expect(getComputedStyle(ring).display).toBe("flex");
        expect(getComputedStyle(ring).alignItems).toBe("center");
        expect(getComputedStyle(ring).justifyContent).toBe("center");
    });
});

describe("asset details page — price and 24h change", () => {
    beforeEach(() => {
        useAssetMock.mockReset().mockReturnValue({ asset: BZE, isLoading: false });
        useBlockedIbcInboundMock.mockReset().mockReturnValue([]);
    });

    it("shows the price and the change of a token with a market", () => {
        renderPage();

        expect(screen.getByText("$2")).toBeInTheDocument();
        expect(screen.getByTestId("price-change")).toHaveTextContent("+1.5%");
    });

    it("shows \"—\" and no change for a token without a price", () => {
        useAssetPriceMock.mockReturnValue({ price: new BigNumber(0), change: 0, hasChange: false, hasPrice: false, isLoading: false });

        renderPage();

        expect(screen.getByText("—")).toBeInTheDocument();
        expect(screen.queryByText("$0")).not.toBeInTheDocument();
        expect(screen.queryByTestId("price-change")).not.toBeInTheDocument();
    });

    it("shows the price but no change figure when no market has the token", () => {
        useAssetPriceMock.mockReturnValue({ ...PRICED_WITH_MARKET, change: 0, hasChange: false });

        renderPage();

        expect(screen.getByText("$2")).toBeInTheDocument();
        expect(screen.queryByTestId("price-change")).not.toBeInTheDocument();
    });
});

describe("asset details page — Communities and Factory links", () => {
    beforeEach(() => {
        useAssetMock.mockReset();
        useBlockedIbcInboundMock.mockReset().mockReturnValue([]);
    });

    it("links a Factory token to its Communities site and its Factory page, next to the Explorer", () => {
        useAssetMock.mockReturnValue({ asset: { ...BZE, type: "Factory", denom: "factory/bze1abc/uhoney" }, isLoading: false });

        renderPage();

        const encoded = "factory%2Fbze1abc%2Fuhoney";
        expect(screen.getByRole("link", { name: /Communities/ })).toHaveAttribute("href", `${getCommunitiesApp().href}/token?denom=${encoded}`);
        expect(screen.getByRole("link", { name: /Factory/ })).toHaveAttribute("href", `${getFactoryApp().href}/tokens/token?denom=${encoded}`);
        expect(screen.getByRole("link", { name: /Explorer/ })).toBeInTheDocument();
    });

    it.each([
        ["native", BZE],
        ["IBC", USDC_N],
    ])("keeps only the Explorer link for a %s asset", (_kind, asset) => {
        useAssetMock.mockReturnValue({ asset, isLoading: false });

        renderPage();

        expect(screen.getByRole("link", { name: /Explorer/ })).toBeInTheDocument();
        expect(screen.queryByRole("link", { name: /Communities/ })).not.toBeInTheDocument();
        expect(screen.queryByRole("link", { name: /Factory/ })).not.toBeInTheDocument();
    });
});

describe("asset details page — unknown asset", () => {
    beforeEach(() => {
        useAssetMock.mockReset();
        useBlockedIbcInboundMock.mockReset().mockReturnValue([]);
    });

    it("shows the shared not found card with a link back to all assets", () => {
        useAssetMock.mockReturnValue({ asset: undefined, isLoading: false });

        renderPage();

        expect(screen.getByTestId("not-found-card")).toBeInTheDocument();
        expect(screen.getByText("Asset not found")).toBeInTheDocument();
        expect(screen.getByText("We couldn't find one for this link. It may be on mainnet or testnet only.")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /Browse all assets/ })).toHaveAttribute("href", "/assets");
        expect(screen.queryByRole("region", { name: "Asset details" })).not.toBeInTheDocument();
    });

    it("does not show the card while the asset is loading", () => {
        useAssetMock.mockReturnValue({ asset: undefined, isLoading: true });

        renderPage();

        expect(screen.queryByTestId("not-found-card")).not.toBeInTheDocument();
        expect(screen.queryByText("Asset not found")).not.toBeInTheDocument();
    });

    it("does not show the card for a known asset", () => {
        useAssetMock.mockReturnValue({ asset: BZE, isLoading: false });

        renderPage();

        expect(screen.queryByTestId("not-found-card")).not.toBeInTheDocument();
    });
});
