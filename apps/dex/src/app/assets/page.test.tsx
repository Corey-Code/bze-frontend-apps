import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import { getExplorerBaseURL, type Asset } from "@bze/bze-ui-kit";

// The assets page reads the asset list, each row's price and the toast helper from
// ui-kit. Those hooks are fed directly; the explorer link helpers stay real.
const { useAssetsMock, useAssetPriceMock } = vi.hoisted(() => ({ useAssetsMock: vi.fn(), useAssetPriceMock: vi.fn() }));

// A priced token with an order-book market, unless a test says otherwise.
const PRICED_WITH_MARKET = { price: new BigNumber(2), change: 1.5, hasChange: true, hasPrice: true, isLoading: false };

vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        useAssets: () => useAssetsMock(),
        useAssetPrice: () => useAssetPriceMock(),
        useToast: () => ({ toast: { success: vi.fn(), error: vi.fn() } }),
    };
});

vi.mock("@/hooks/useNavigation", () => ({
    assetPagePath: (denom: string) => `/assets/details?denom=${denom}`,
}));

// The expanded details pull markets, pools and supply; here they only mark the row as open.
vi.mock("@/components/ui/assets/asset-details", () => ({ AssetDetails: () => <div>asset details</div> }));

import AssetsPage from "./page";

const BZE: Asset = {
    type: "Native",
    denom: "ubze",
    decimals: 6,
    name: "BeeZee",
    ticker: "BZE",
    logo: "",
    stable: false,
    verified: true,
    supply: BigInt(1000),
};

const HONEY: Asset = { ...BZE, type: "Factory", denom: "factory/bze1abc/uhoney", name: "Honey", ticker: "HONEY", verified: false };

const USDC: Asset = {
    ...BZE,
    type: "IBC",
    denom: "ibc/6490A7EAB61059BFC1CDDEB05917DD70BDF3A611654162A1A47DB930D40D8AF4",
    name: "USDC",
    ticker: "USDC",
};

// The explorer links open in a new tab; jsdom can't navigate, so the click's default is dropped.
const preventNavigation = (e: MouseEvent) => e.preventDefault();

function renderPage() {
    return render(<AssetsPage />, {
        wrapper: ({ children }: { children: ReactNode }) => (
            <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
        ),
    });
}

beforeEach(() => {
    useAssetPriceMock.mockReset().mockReturnValue(PRICED_WITH_MARKET);
});

describe("assets page — explorer links", () => {
    beforeEach(() => {
        useAssetsMock.mockReturnValue({ isLoading: false, assetsLpExcluded: [BZE, HONEY, USDC] });
        window.addEventListener("click", preventNavigation, true);
    });

    afterEach(() => {
        window.removeEventListener("click", preventNavigation, true);
    });

    it("links every asset type to its explorer token page in a new tab", () => {
        renderPage();

        const hrefs = screen.getAllByRole("link", { name: "View on explorer" }).map((link) => {
            expect(link).toHaveAttribute("target", "_blank");
            return link.getAttribute("href");
        });
        expect(hrefs).toEqual([
            `${getExplorerBaseURL()}/tokens/ubze`,
            `${getExplorerBaseURL()}/tokens/ibc%2F6490A7EAB61059BFC1CDDEB05917DD70BDF3A611654162A1A47DB930D40D8AF4`,
            `${getExplorerBaseURL()}/tokens/factory%2Fbze1abc%2Fuhoney`,
        ]);
    });

    it("doesn't toggle the row's details when the explorer link is clicked", async () => {
        const user = userEvent.setup();
        renderPage();

        await user.click(screen.getAllByRole("link", { name: "View on explorer" })[0]);

        expect(screen.queryByText("asset details")).not.toBeInTheDocument();
        expect(screen.getAllByRole("button", { name: "Toggle details" })[0]).toHaveAttribute("aria-expanded", "false");
    });

    it("still toggles the details from the row itself", async () => {
        const user = userEvent.setup();
        renderPage();

        await user.click(screen.getAllByRole("button", { name: "Toggle details" })[0]);

        expect(screen.getByText("asset details")).toBeInTheDocument();
    });
});

describe("assets page — what Verified means", () => {
    beforeEach(() => {
        useAssetsMock.mockReturnValue({ isLoading: false, assetsLpExcluded: [BZE, HONEY] });
    });

    it("explains the badge in a note above the list", () => {
        renderPage();
        expect(screen.getByText("What does Verified mean?")).toBeInTheDocument();
        expect(screen.getByText(/minting power has been permanently given up/)).toBeInTheDocument();
    });

    it("marks only verified assets, and tapping the mark doesn't open the row", async () => {
        const user = userEvent.setup();
        renderPage();

        const badges = screen.getAllByRole("button", { name: "Verified" });
        expect(badges).toHaveLength(1);
        await user.click(badges[0]);
        expect(screen.queryByText("asset details")).not.toBeInTheDocument();
    });
});

// Each row shows its price and change twice: once beside the name, once in the phone line.
describe("assets page — price and 24h change", () => {
    beforeEach(() => {
        useAssetsMock.mockReturnValue({ isLoading: false, assetsLpExcluded: [HONEY] });
    });

    it("shows the price and the change of a token with a market", () => {
        renderPage();

        expect(screen.getAllByText("$2")).toHaveLength(2);
        expect(screen.getAllByTestId("price-change")[0]).toHaveTextContent("+1.5%");
    });

    it("shows \"—\" and no change for a token without a price", () => {
        useAssetPriceMock.mockReturnValue({ price: new BigNumber(0), change: 0, hasChange: false, hasPrice: false, isLoading: false });

        renderPage();

        expect(screen.getAllByText("—")).toHaveLength(2);
        expect(screen.queryByText("$0")).not.toBeInTheDocument();
        expect(screen.queryByTestId("price-change")).not.toBeInTheDocument();
    });

    it("shows the price but no change figure when no market has the token", () => {
        useAssetPriceMock.mockReturnValue({ ...PRICED_WITH_MARKET, change: 0, hasChange: false });

        renderPage();

        expect(screen.getAllByText("$2")).toHaveLength(2);
        expect(screen.queryByTestId("price-change")).not.toBeInTheDocument();
        expect(screen.queryByText("0%")).not.toBeInTheDocument();
    });
});
