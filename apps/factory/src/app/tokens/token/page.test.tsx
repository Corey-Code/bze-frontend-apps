import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { PendingTxProvider, createPendingTxStore } from "@/contexts/pending-tx";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { sumStakedAmount } from "@bze/bze-ui-kit";

// The token page (BFE-271) off its chain hooks: the admin query, the asset list, the setup facts, the
// compounded reward and the simple rewards are mocked, so each admin state can be asserted on its own.
const m = vi.hoisted(() => ({
    navigate: vi.fn(),
    tx: vi.fn(),
    replace: vi.fn(),
    query: {} as Record<string, string | undefined>,
    address: "bze1owner" as string | undefined,
    admin: vi.fn<(denom: string) => Promise<string | undefined>>(),
    /** Undefined = a v8.2.0-style answer: mintable follows the admin. */
    mintable: undefined as boolean | undefined,
    assets: [] as { denom: string; ticker: string; name: string; decimals: number; logo: string; supply: bigint; halted?: boolean }[],
    assetsLoading: false,
    setup: vi.fn(),
    denomReward: vi.fn(),
    stakingRewards: vi.fn(),
    staked: vi.fn(),
    pools: [] as Record<string, string>[],
    markets: [] as Record<string, string>[],
    raffles: [] as Record<string, unknown>[],
    registry: "not-listed",
    supplyDenoms: [] as string[],
}));

vi.mock("@/hooks/useNavigation", () => ({
    useNavigation: () => ({ navigate: m.navigate, replace: m.replace }),
    useNavigationWithParams: () => ({
        navigate: m.navigate,
        replace: m.replace,
        denomParam: m.query.denom ?? null,
        getQueryParam: (k: string) => m.query[k] ?? null,
    }),
}));
vi.mock("@/hooks/useTokenSupply", () => ({
    useTokenSupply: (denom: string) => {
        m.supplyDenoms.push(denom);
        return { supply: "4000000", isLoading: false, refresh: vi.fn() };
    },
}));
vi.mock("@/hooks/useTokenSetup", () => ({ useTokenSetup: () => m.setup() }));
vi.mock("@/hooks/useDenomReward", () => ({ useDenomReward: () => m.denomReward() }));
vi.mock("@/hooks/useStakingRewards", () => ({ useStakingRewards: () => m.stakingRewards() }));
vi.mock("@/hooks/useRegistryListing", () => ({ useRegistryListing: () => ({ status: m.registry, retry: vi.fn() }) }));
vi.mock("@/hooks/useTokenMetadata", () => ({ useTokenMetadata: () => ({ metadata: undefined, isLoading: false, refresh: vi.fn() }) }));
vi.mock("@/hooks/useFactoryTx", () => ({ useFactoryTx: () => ({ tx: m.tx }) }));
vi.mock("@/hooks/useFactoryContext", () => ({ useFactoryContext: () => ({ refreshAssetsAfterTx: vi.fn(async () => {}) }) }));
vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: m.address }) }));
vi.mock("@/components/manage/brand-kit-card", () => ({ BrandKitCard: ({ access }: { access: string }) => <div>brand kit {access}</div> }));
vi.mock("@/components/manage/metadata-card", () => ({ MetadataCard: ({ access }: { access: string }) => <div>metadata {access}</div> }));
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    const { default: BigNumber } = await import("bignumber.js");
    const byDenom = (denom: string) => m.assets.find(a => a.denom === denom);
    return {
        ...actual,
        TokenLogo: () => null,
        useGasFeeEstimate: () => ({ amount: new BigNumber(20000), displayAmount: new BigNumber("0.02"), ticker: "TBZE", denom: "ubze", isNative: true, isLoading: false }),
        useToast: () => ({ toast: { success: vi.fn() } }),
        getFactoryDenomAuthority: async (denom: string) => {
            const admin = await m.admin(denom);
            return admin === undefined ? undefined : { admin, mintable: m.mintable ?? admin !== "", mintableKnown: m.mintable !== undefined };
        },
        useAssets: () => ({
            assets: m.assets,
            isLoading: m.assetsLoading,
            getAsset: byDenom,
            denomTicker: (d: string) => byDenom(d)?.ticker ?? d,
        }),
        useAsset: (denom: string) => ({ asset: byDenom(denom), isLoading: false }),
        useBalance: () => ({ balance: { amount: new BigNumber(1000000) } }),
        useMaxSpendable: () => ({ gasFee: { amount: new BigNumber(0) } }),
        useCreationFees: () => ({ denomRewardLimits: { maxPrizeDenomsPerDr: 5 } }),
        useToast: () => ({ toast: { success: vi.fn() } }),
        getCommunitiesApp: () => ({ href: "https://communities.example" }),
        getDexApp: () => ({ href: "https://dex.example" }),
        getBurnerApp: () => ({ href: "https://burner.example" }),
        getExplorerBaseURL: () => "https://explorer.example",
        useLiquidityPools: () => ({ pools: m.pools, isLoading: false }),
        useMarkets: () => ({ markets: m.markets, isLoading: false }),
        useEpochs: () => ({ hourEpochInfo: { current_epoch: 1n }, dayEpochInfo: { current_epoch: 10n } }),
        getRafflesOrThrow: async () => m.raffles,
        useStakedAmount: () => m.staked(),
    };
});

import TokenPage from "./page";

const OWNER = "bze1owner";
const OTHER = "bze1other";
const NEW_ADMIN = "bze1newadmin000000000000000000000000000";
const DENOM = `factory/${OWNER}/utok`;
const ENCODED = encodeURIComponent(DENOM);
const TOKEN_PAGE = `/tokens/token?denom=${ENCODED}`;
const BURNER_HREF = `https://burner.example/coin?coin=${ENCODED}`;
const TOK = { denom: DENOM, ticker: "TOK", name: "Tok Token", decimals: 6, logo: "", supply: 1000000n };
const BZE = { denom: "ubze", ticker: "BZE", name: "BeeZee", decimals: 6, logo: "", supply: 1000000n };

const item = (key: string, state: string) => ({ key, title: key, detail: "", state, optional: false, href: "" });

const setup = (overrides: Record<string, unknown> = {}) => ({
    items: [item("created", "done"), item("pool", "todo"), item("holderRewards", "todo"), item("brandKit", "todo")],
    doneCount: 1,
    totalCount: 4,
    isLoading: false,
    hasError: false,
    refresh: vi.fn(),
    denomReward: undefined,
    pools: [],
    hasMarket: false,
    hasStakers: false,
    ...overrides,
});

const noDenomReward = () => ({ denomReward: undefined, schedules: [], prizes: [], isLoading: false, hasError: false, refresh: vi.fn() });

const wrapper = ({ children }: { children: ReactNode }) => {
    let value: string | null = null;
    const store = createPendingTxStore({ read: () => value, write: (v) => { value = v; } });
    return <ChakraProvider value={defaultSystem}><PendingTxProvider store={store}>{children}</PendingTxProvider></ChakraProvider>;
};
const renderPage = () => render(<TokenPage />, { wrapper });

/** The page once the admin query answered (the Burn item is always there; the setup chips too). */
const renderSettled = async () => {
    renderPage();
    await waitFor(() => {
        expect(screen.queryByTestId("admin-item-loading")).not.toBeInTheDocument();
        expect(screen.queryByTestId("raffle-loading")).not.toBeInTheDocument();
    });
};

const returnOf = (href: string | null) => new URLSearchParams((href ?? "").split("?").slice(1).join("?"));

beforeEach(() => {
    vi.clearAllMocks();
    m.query = { denom: DENOM };
    m.address = OWNER;
    m.assets = [TOK, BZE];
    m.assetsLoading = false;
    m.admin.mockResolvedValue(OWNER);
    m.mintable = undefined;
    m.setup.mockReturnValue(setup());
    m.denomReward.mockReturnValue(noDenomReward());
    m.stakingRewards.mockReturnValue({ rewards: [], isLoading: false, hasError: false, refresh: vi.fn() });
    m.staked.mockReturnValue({ stakedAmount: sumStakedAmount(DENOM, undefined, []), isLoading: false, hasError: false, reload: vi.fn() });
    m.pools = [];
    m.markets = [];
    m.raffles = [];
    m.registry = "not-listed";
    m.supplyDenoms = [];
});

/** Every state: burning is the Burner AppLink, and the Factory has no burn form (epic decision 13). */
function expectBurnOnBurner() {
    const burn = screen.getByTestId("burn-item");
    expect(within(burn).getByText("Burn tokens")).toBeInTheDocument();
    expect(within(burn).getByRole("link", { name: /Burner/ })).toHaveAttribute("href", BURNER_HREF);
    expect(within(burn).getByRole("link", { name: /Burner/ })).toHaveAttribute("data-app", "burner");
    expect(screen.queryByText(/How many to burn/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Burn/ })).not.toBeInTheDocument();
}

describe("token page: the Staked stat", () => {
    const stakedOf = (denomReward: { staked_amount: string } | undefined) => ({
        stakedAmount: sumStakedAmount(DENOM, denomReward, [
            { staking_denom: DENOM, staked_amount: "2000000", payouts: 4, duration: 10 },
            { staking_denom: DENOM, staked_amount: "3000000", payouts: 10, duration: 10 },
            { staking_denom: "ubze", staked_amount: "9000000", payouts: 1, duration: 10 },
        ]),
        isLoading: false,
        hasError: false,
        reload: vi.fn(),
    });

    it("without a compounded reward: the total locked in simple rewards and its own DR line", async () => {
        m.staked.mockReturnValue(stakedOf(undefined));
        await renderSettled();
        const stats = screen.getByTestId("token-stats");
        expect(stats).toHaveTextContent("Staked5 TOKno compounded reward yet");
        expect(stats).not.toHaveTextContent("Not stakable yet");
    });

    it("with a compounded reward: its stake plus every simple reward's, finished ones included", async () => {
        const denomReward = { staking_denom: DENOM, staked_amount: "1000000", lock: 5, min_stake: "0" };
        m.setup.mockReturnValue(setup({ denomReward }));
        m.staked.mockReturnValue(stakedOf(denomReward));
        await renderSettled();
        expect(screen.getByTestId("token-stats")).toHaveTextContent("Staked6 TOKhas a compounded reward");
    });

    it("an unreadable staked amount says so and leaves the compounded reward line out", async () => {
        m.staked.mockReturnValue({ stakedAmount: undefined, isLoading: false, hasError: true, reload: vi.fn() });
        await renderSettled();
        const stats = screen.getByTestId("token-stats");
        expect(stats).toHaveTextContent("StakedUnknown");
        expect(stats).not.toHaveTextContent("compounded reward");
    });

    it("a failed compounded reward read leaves its line out instead of saying there is none", async () => {
        m.setup.mockReturnValue(setup({ hasError: true, denomRewardError: true }));
        m.staked.mockReturnValue(stakedOf(undefined));
        await renderSettled();
        const stats = screen.getByTestId("token-stats");
        expect(stats).toHaveTextContent("Staked5 TOK");
        expect(stats).not.toHaveTextContent("compounded reward");
    });
});

describe("token page: the seven admin states", () => {
    it("your token, you are admin: mint, edit, Permissions with transfer and renounce", async () => {
        await renderSettled();
        expect(screen.getByTestId("owner-badge")).toHaveTextContent("Created by you · you are admin");
        expect(screen.getByRole("button", { name: "Mint" })).toBeInTheDocument();
        expect(within(screen.getByTestId("metadata-item")).getByRole("button", { name: "Edit" })).toBeInTheDocument();
        const permissions = within(screen.getByTestId("permissions-section"));
        expect(permissions.getByTestId("permissions-status")).toHaveTextContent(/^Admin: your wallet$/);
        expect(permissions.getByTestId("transfer-admin-item")).toBeInTheDocument();
        expect(permissions.getByRole("button", { name: "Renounce…" })).toBeInTheDocument();
        expect(within(screen.getByTestId("token-stats")).getByText("You hold")).toBeInTheDocument();
        expect(screen.queryByTestId("admin-unknown")).not.toBeInTheDocument();
        expectBurnOnBurner();
    });

    it("v8.3.0 answer with mintable true: Mint and the Mintable badge", async () => {
        m.mintable = true;
        await renderSettled();
        expect(screen.getByRole("button", { name: "Mint" })).toBeInTheDocument();
        expect(screen.queryByTestId("minting-off-item")).not.toBeInTheDocument();
        expect(screen.getByText("Mintable")).toBeInTheDocument();
    });

    it("v8.3.0 answer with mintable true: the admin gets Turn off minting; a v8.2.0 answer (no field) hides it", async () => {
        m.mintable = true;
        await renderSettled();
        expect(screen.getByTestId("disable-minting-item")).toBeInTheDocument();
        cleanup();

        m.mintable = undefined;
        await renderSettled();
        expect(screen.getByRole("button", { name: "Mint" })).toBeInTheDocument();
        expect(screen.queryByTestId("disable-minting-item")).not.toBeInTheDocument();
    });

    it("turning minting off from the page: after the tx the admin is asked again, Mint goes and the minting-off state shows", async () => {
        m.mintable = true;
        m.tx.mockImplementation(async (_msgs: unknown, opts: { onBroadcast?: (h: string) => void; onSuccess?: (r: { txhash: string; height: number; code: number }) => void }) => {
            m.mintable = false; // what the chain answers from now on
            opts.onBroadcast?.("ABCDEF0123456789");
            opts.onSuccess?.({ txhash: "ABCDEF0123456789", height: 42, code: 0 });
            return true;
        });
        const user = userEvent.setup();
        await renderSettled();
        expect(screen.getByRole("button", { name: "Mint" })).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Turn off…" }));
        await user.type(screen.getByPlaceholderText("TOK"), "TOK");
        await user.click(screen.getByRole("button", { name: "Turn off minting" }));

        expect(await screen.findByTestId("minting-off-item")).toHaveTextContent("Minting is turned off for this token for good.");
        expect(screen.queryByRole("button", { name: "Mint" })).not.toBeInTheDocument();
        expect(screen.queryByTestId("disable-minting-item")).not.toBeInTheDocument();
        expect(screen.getByText("Fixed supply")).toBeInTheDocument();
    });

    it("your token, admin kept but minting turned off: no Mint, Fixed supply, the note, other admin actions stay", async () => {
        m.mintable = false;
        await renderSettled();
        expect(screen.queryByRole("button", { name: "Mint" })).not.toBeInTheDocument();
        expect(screen.queryByTestId("mint-item")).not.toBeInTheDocument();
        expect(screen.getByTestId("minting-off-item")).toHaveTextContent("Minting is turned off for this token for good.");
        expect(screen.getByText("Fixed supply")).toBeInTheDocument();
        expect(screen.queryByText("Mintable")).not.toBeInTheDocument();
        const permissions = within(screen.getByTestId("permissions-section"));
        expect(permissions.getByTestId("transfer-admin-item")).toBeInTheDocument();
        expect(permissions.getByTestId("renounce-admin-item")).toBeInTheDocument();
        expectBurnOnBurner();
    });

    it("your token, admin given up: no admin actions, details frozen, Permissions says so", async () => {
        m.admin.mockResolvedValue("");
        await renderSettled();
        expect(screen.getByTestId("owner-badge")).toHaveTextContent("Created by you · admin given up");
        expect(within(screen.getByTestId("token-header")).getByText("Fixed supply")).toBeInTheDocument();
        expect(screen.queryByTestId("mint-item")).not.toBeInTheDocument();
        expect(within(screen.getByTestId("metadata-item")).getByText("Frozen")).toBeInTheDocument();
        expect(screen.queryByText(/Frozen: the admin was given up/)).not.toBeInTheDocument();
        expect(within(screen.getByTestId("metadata-item")).getByRole("button", { name: "View" })).toBeInTheDocument();
        expect(screen.getByTestId("permissions-status")).toHaveTextContent("Admin renounced");
        expect(screen.queryByTestId("renounce-admin-item")).not.toBeInTheDocument();
        expectBurnOnBurner();
    });

    it("your token, admin transferred: badge names the admin, no admin actions", async () => {
        m.admin.mockResolvedValue(NEW_ADMIN);
        await renderSettled();
        expect(screen.getByTestId("owner-badge")).toHaveTextContent(/^Created by you · admin is bze1ne/);
        expect(screen.queryByTestId("mint-item")).not.toBeInTheDocument();
        expect(within(screen.getByTestId("metadata-item")).getByRole("button", { name: "View" })).toBeInTheDocument();
        expect(screen.getByTestId("permissions-status")).toHaveTextContent(/^Admin: bze1ne/);
        expect(screen.getByTestId("permissions-status")).toHaveAttribute("title", NEW_ADMIN);
        expect(screen.queryByTestId("transfer-admin-item")).not.toBeInTheDocument();
        expectBurnOnBurner();
    });

    it("someone else's token: no badge, only what anyone can do", async () => {
        m.address = OTHER;
        await renderSettled();
        expect(screen.queryByTestId("owner-badge")).not.toBeInTheDocument();
        expect(screen.queryByTestId("mint-item")).not.toBeInTheDocument();
        expect(screen.queryByTestId("renounce-admin-item")).not.toBeInTheDocument();
        // Permissionless actions are offered to everyone.
        expect(screen.getByRole("link", { name: "Start raffle" })).toBeInTheDocument();
        expect(within(screen.getByTestId("compounded-item")).getByRole("button", { name: "Create" })).toBeInTheDocument();
        expect(within(screen.getByTestId("registry-item")).getByRole("link", { name: "View" })).toBeInTheDocument();
        expect(within(screen.getByTestId("pair-item")).getByRole("link", { name: "Create" })).toBeInTheDocument();
        expectBurnOnBurner();
    });

    it("a wallet that was handed admin: You are admin, with the admin actions", async () => {
        m.address = NEW_ADMIN;
        m.admin.mockResolvedValue(NEW_ADMIN);
        await renderSettled();
        expect(screen.getByTestId("owner-badge")).toHaveTextContent("You are admin");
        expect(screen.getByRole("button", { name: "Mint" })).toBeInTheDocument();
        expect(screen.getByTestId("renounce-admin-item")).toBeInTheDocument();
        expectBurnOnBurner();
    });

    it("disconnected: no You hold, no badge, no admin actions", async () => {
        m.address = undefined;
        await renderSettled();
        expect(screen.queryByText("You hold")).not.toBeInTheDocument();
        expect(within(screen.getByTestId("token-stats")).getByText("Supply")).toBeInTheDocument();
        expect(screen.queryByTestId("owner-badge")).not.toBeInTheDocument();
        expect(screen.queryByTestId("mint-item")).not.toBeInTheDocument();
        // Permissions: the status line only.
        expect(screen.getByTestId("permissions-status")).toHaveTextContent(`Admin: ${OWNER}`);
        expect(screen.queryByTestId("transfer-admin-item")).not.toBeInTheDocument();
        expect(screen.queryByTestId("renounce-admin-item")).not.toBeInTheDocument();
        expectBurnOnBurner();
    });

    it("admin query error: the notice with Retry, never shown as not admin", async () => {
        m.admin.mockResolvedValue(undefined);
        await renderSettled();
        expect(screen.getByTestId("admin-unknown")).toHaveTextContent(
            "Unable to verify admin permissions. Actions that need admin stay hidden until we know.",
        );
        expect(screen.queryByTestId("owner-badge")).not.toBeInTheDocument();
        expect(screen.queryByTestId("mint-item")).not.toBeInTheDocument();
        expect(within(screen.getByTestId("token-header")).getByText("Admin unknown")).toBeInTheDocument();
        expectBurnOnBurner();

        m.admin.mockResolvedValue(OWNER);
        await userEvent.click(within(screen.getByTestId("admin-unknown")).getByRole("button", { name: /Retry/ }));
        expect(await screen.findByRole("button", { name: "Mint" })).toBeInTheDocument();
        expect(screen.queryByTestId("admin-unknown")).not.toBeInTheDocument();
        expect(m.admin).toHaveBeenCalledTimes(2);
        expect(m.admin).toHaveBeenCalledWith(DENOM);
    });
});

describe("token page", () => {
    it("shows shimmers for the admin-only items while the admin query runs", () => {
        m.admin.mockReturnValue(new Promise(() => undefined));
        renderPage();
        expect(screen.getAllByTestId("admin-item-loading").length).toBeGreaterThan(0);
        expect(screen.queryByTestId("mint-item")).not.toBeInTheDocument();
        expect(screen.queryByTestId("owner-badge")).not.toBeInTheDocument();
        expectBurnOnBurner();
    });

    it("opens the mint form under its item for the admin", async () => {
        await renderSettled();
        await userEvent.click(screen.getByRole("button", { name: "Mint" }));
        expect(screen.getByTestId("mint-form")).toBeInTheDocument();
        await userEvent.type(screen.getByPlaceholderText("e.g. 1000"), "6");
        expect(screen.getByTestId("mint-sentence")).toHaveTextContent("New supply 10 TOK");
        expect(screen.getByRole("button", { name: "Mint 6 TOK" })).toBeEnabled();
    });

    it("mint: an invalid amount says why at once, without leaving the field; an empty one stays quiet", async () => {
        await renderSettled();
        await userEvent.click(screen.getByRole("button", { name: "Mint" }));
        const input = screen.getByPlaceholderText("e.g. 1000");
        // Empty: the button waits, no error yet.
        expect(screen.getByRole("button", { name: "Mint TOK" })).toBeDisabled();
        expect(screen.queryByText("Amount is required.")).not.toBeInTheDocument();

        await userEvent.type(input, "0");
        expect(input).toHaveFocus();
        expect(screen.getByText("Amount must be greater than zero.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Mint TOK" })).toBeDisabled();

        await userEvent.clear(input);
        await userEvent.type(input, "1.1234567");
        expect(screen.getByText(/^At most 6 decimal places/)).toBeInTheDocument();

        await userEvent.clear(input);
        expect(screen.queryByText(/^At most 6 decimal places/)).not.toBeInTheDocument();
        expect(screen.queryByText("Amount is required.")).not.toBeInTheDocument();
    });

    it("an unknown denom gets the shared not found card and queries nothing", () => {
        m.query = { denom: `factory/${OWNER}/missing` };
        renderPage();
        expect(screen.getByTestId("not-found-card")).toBeInTheDocument();
        expect(screen.getByText("Token not found")).toBeInTheDocument();
        expect(screen.getByText("We couldn't find one for this link. It may be on mainnet or testnet only.")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /Browse all tokens/ })).toHaveAttribute("href", "/tokens");
        expect(screen.queryByTestId("token-page-state")).not.toBeInTheDocument();
        expect(m.admin).not.toHaveBeenCalled();
        expect(m.supplyDenoms).toEqual([]);
    });

    it("an unknown denom shows no not found card while the assets load", () => {
        m.query = { denom: `factory/${OWNER}/missing` };
        m.assetsLoading = true;
        renderPage();
        expect(screen.queryByTestId("not-found-card")).not.toBeInTheDocument();
        expect(screen.queryByText("Token not found")).not.toBeInTheDocument();
    });

    it("a token not made with Factory points to its DEX page", () => {
        m.query = { denom: "ubze" };
        renderPage();
        expect(screen.getByText("Only tokens made with Factory have a page here.")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /DEX/ })).toHaveAttribute("href", "https://dex.example/assets/details?denom=ubze");
        expect(screen.getByTestId("token-page-state")).toBeInTheDocument();
        expect(screen.queryByTestId("not-found-card")).not.toBeInTheDocument();
        expect(m.admin).not.toHaveBeenCalled();
    });

    it("ignores ?tab= and renders every group", async () => {
        m.query = { denom: DENOM, tab: "control" };
        await renderSettled();
        for (const name of ["Supply", "Details and look", "Trading", "Rewards on TOK", "Permissions"]) {
            expect(screen.getByRole("region", { name })).toBeInTheDocument();
        }
        expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    });

    it("header: breadcrumb, denom, and the DEX, Communities and Explorer links", async () => {
        await renderSettled();
        const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
        expect(within(crumbs).getByRole("link", { name: "Tokens" })).toHaveAttribute("href", "/tokens");
        expect(crumbs).toHaveTextContent("TOK");
        expect(screen.getByText(DENOM)).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /^DEX/ })).toHaveAttribute("href", `https://dex.example/assets/details?denom=${ENCODED}`);
        expect(screen.getByRole("link", { name: /Communities/ })).toHaveAttribute("href", `https://communities.example/token?denom=${ENCODED}`);
        expect(screen.getByRole("link", { name: /Explorer/ })).toHaveAttribute("href", `https://explorer.example/tokens/${ENCODED}`);
    });

    it("no setup summary, no group descriptions, no create-simple-reward item", async () => {
        await renderSettled();
        expect(screen.queryByTestId("setup-chips")).not.toBeInTheDocument();
        expect(screen.queryByText(/Getting there|All set/)).not.toBeInTheDocument();
        expect(screen.queryByText(/How TOK appears everywhere|Where TOK can be traded|Anyone can add/)).not.toBeInTheDocument();
        expect(screen.queryByText(/New TOK goes to your wallet|Destroy TOK you hold|Colours and font/)).not.toBeInTheDocument();
        expect(screen.queryByTestId("new-simple-reward")).not.toBeInTheDocument();
        expect(screen.queryByText("Create a simple reward")).not.toBeInTheDocument();
    });

    it("labels: Create DEX market, Create, Edit, and a grey You created it badge", async () => {
        m.pools = [{ id: "p1", base: DENOM, quote: "ubze", lp_denom: "ulp_tok_ubze", reserve_base: "2000000", reserve_quote: "1000000", creator: OWNER }];
        await renderSettled();
        const pair = within(screen.getByTestId("pair-item"));
        expect(pair.getByText("Create DEX market")).toBeInTheDocument();
        expect(screen.queryByText("Pair with another token")).not.toBeInTheDocument();
        expect(within(screen.getByTestId("compounded-item")).getByRole("button", { name: "Create" })).toBeInTheDocument();
        expect(screen.queryByRole("link", { name: "Make TOK stakable" })).not.toBeInTheDocument();
        expect(within(screen.getByTestId("metadata-item")).getByRole("button", { name: "Edit" })).toBeInTheDocument();
        expect(within(screen.getByTestId("brand-kit-item")).getByRole("link", { name: "Edit brand kit" }))
            .toHaveAttribute("href", expect.stringMatching(new RegExp(`^/brand-kit\\?denom=${ENCODED}&return=`)));
        expect(within(screen.getByTestId("registry-item")).getByRole("link", { name: "View" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /View details|Edit details|^Open$/ })).not.toBeInTheDocument();
        expect(within(screen.getByTestId("trading-pool-p1")).getByTestId("created-badge")).toHaveTextContent("You created it");
    });

    it("group links carry the way back to this page", async () => {
        m.pools = [{ id: "p1", base: DENOM, quote: "ubze", lp_denom: "ulp_tok_ubze", reserve_base: "2000000", reserve_quote: "1000000", creator: OWNER }];
        await renderSettled();
        const hrefs = [
            screen.getByRole("link", { name: "Start raffle" }),
            within(screen.getByTestId("registry-item")).getByRole("link", { name: "View" }),
            within(screen.getByTestId("pair-item")).getByRole("link", { name: "Create" }),
        ].map(link => link.getAttribute("href"));
        // Make TOK stakable explains first; its dialog leads to the compounded reward form.
        await userEvent.click(within(screen.getByTestId("compounded-item")).getByRole("button", { name: "Create" }));
        const dialog = within(await screen.findByRole("dialog"));
        expect(dialog.getByText("For TOK to be stakable, it needs a staking reward. Create a compounded staking reward for it.")).toBeInTheDocument();
        hrefs.push(dialog.getByRole("link", { name: "Create compounded reward" }).getAttribute("href"));

        for (const href of hrefs) {
            expect(returnOf(href).get("return")).toBe(TOKEN_PAGE);
            expect(returnOf(href).get("returnLabel")).toBe("TOK");
        }
        expect(hrefs[0]).toMatch(/^\/raffle\/new\?denom=/);
        expect(hrefs[1]).toMatch(/^\/official\?denom=/);
        expect(hrefs[2]).toMatch(new RegExp(`^/create/market\\?base=${ENCODED}&`));
        expect(hrefs[3]).toMatch(new RegExp(`^/denom-reward/new\\?denom=${ENCODED}&`));
    });

    it("trading: a pool with its price, You created it, DEX; a halted token gets no create buttons", async () => {
        m.pools = [{ id: "p1", base: DENOM, quote: "ubze", lp_denom: "ulp_tok_ubze", reserve_base: "2000000", reserve_quote: "1000000", creator: OWNER }];
        m.markets = [{ base: "ubze", quote: DENOM, creator: OTHER }];
        const { unmount } = render(<TokenPage />, { wrapper });
        await waitFor(() => expect(screen.queryByTestId("raffle-loading")).not.toBeInTheDocument());
        const pool = screen.getByTestId("trading-pool-p1");
        expect(pool).toHaveTextContent("TOK/BZE pool");
        expect(pool).toHaveTextContent("You created it");
        expect(pool).toHaveTextContent("1 TOK = 0.5 BZE · 2 TOK + 1 BZE in the pool");
        expect(within(pool).getByRole("link", { name: /DEX/ })).toHaveAttribute("href", "https://dex.example/pools/details?id=p1");
        const reward = within(pool).getByRole("link", { name: "Reward LPs" }).getAttribute("href") ?? "";
        expect(reward).toMatch(new RegExp(`^/reward/new\\?staking=ulp_tok_ubze&prize=${encodeURIComponent(DENOM)}&return=`));
        const market = screen.getByTestId(`trading-market-ubze/${DENOM}`);
        expect(market).not.toHaveTextContent("You created it");
        unmount();

        m.assets = [{ ...TOK, halted: true }, BZE];
        await renderSettled();
        expect(screen.queryByTestId("pair-item")).not.toBeInTheDocument();
        expect(screen.queryByRole("link", { name: "Reward LPs" })).not.toBeInTheDocument();
        expect(screen.queryByTestId("raffle-item")).not.toBeInTheDocument();
    });

    it("rewards: the compounded reward's daily prizes, actions, no Airdrop, and DEX opening its DEX page in a new tab", async () => {
        m.denomReward.mockReturnValue({
            ...noDenomReward(),
            denomReward: { staking_denom: DENOM, staked_amount: "0", lock: 5, min_stake: "0" },
            schedules: [{ schedule_id: "s1", prize_denom: "ubze", daily_amount: "50000000", duration: 30, payouts: 27 }],
            prizes: [{ prize_denom: "ubze", last_distribution_epoch: "9" }],
        });
        await renderSettled();
        expect(screen.getByTestId("daily-prize-line")).toHaveTextContent("50 BZE / day · 27 / 30 days");
        expect(screen.getByTestId("reward-spec")).toHaveTextContent("Unlock 5d · Paying daily");
        // The half-width card puts the actions on their own row under the facts.
        expect(screen.getByTestId("compounded-item")).toHaveAttribute("data-layout", "stacked");
        expect(returnOf(within(screen.getByTestId("daily-prize-line")).getByRole("link", { name: "Extend" }).getAttribute("href")).get("return")).toBe(TOKEN_PAGE);
        expect(screen.getByRole("link", { name: "Add daily prize" })).toHaveAttribute("href", expect.stringMatching(/^\/denom-reward\/schedule\?denom=/));
        const actions = within(screen.getByTestId("compounded-actions"));
        expect(actions.queryByRole("button", { name: "Airdrop" })).not.toBeInTheDocument();
        expect(actions.queryByRole("link", { name: "Airdrop" })).not.toBeInTheDocument();
        expect(screen.queryByTestId("airdrop-disabled")).not.toBeInTheDocument();
        expect(within(screen.getByTestId("compounded-item")).queryByRole("button", { name: "Create" })).not.toBeInTheDocument();

        expect(screen.queryByRole("link", { name: /Details/ })).not.toBeInTheDocument();
        const details = actions.getByRole("link", { name: /DEX/ });
        expect(details).toHaveAttribute("href", `https://dex.example/staking/details?id=${encodeURIComponent(`compounded:${DENOM}`)}`);
        expect(details).toHaveAttribute("target", "_blank");
        expect(details).toHaveAttribute("rel", "noopener noreferrer");
    });

    it("rewards: simple rewards on the token have Extend, Airdrop once someone stakes them, and a DEX link", async () => {
        m.denomReward.mockReturnValue({
            ...noDenomReward(),
            denomReward: { staking_denom: DENOM, staked_amount: "5000000", lock: 5, min_stake: "0" },
        });
        m.pools = [{ id: "p1", base: DENOM, quote: "ubze", lp_denom: "ulp_tok_ubze", reserve_base: "1", reserve_quote: "1", creator: OTHER }];
        m.stakingRewards.mockReturnValue({
            rewards: [
                { reward_id: "000000000001", staking_denom: DENOM, prize_denom: "ubze", prize_amount: "1000000", duration: 10, payouts: 4, staked_amount: "7" },
                { reward_id: "000000000002", staking_denom: "ulp_tok_ubze", prize_denom: "ubze", prize_amount: "1000000", duration: 10, payouts: 10 },
                // Pays out in TOK but stakes something else: not on the page.
                { reward_id: "000000000003", staking_denom: "ubze", prize_denom: DENOM, prize_amount: "1000000", duration: 10, payouts: 1 },
            ],
            isLoading: false,
            hasError: false,
            refresh: vi.fn(),
        });
        await renderSettled();
        expect(within(screen.getByTestId("compounded-actions")).queryByRole("link", { name: "Airdrop" })).not.toBeInTheDocument();
        const rows = screen.getAllByTestId("simple-reward-row");
        expect(rows).toHaveLength(2);
        // The id without its leading zeros, and the actions on their own row in the half-width card.
        expect(within(rows[0]).getByTestId("simple-reward-id")).toHaveTextContent(/^#1$/);
        expect(rows[0]).toHaveAttribute("data-layout", "stacked");
        expect(within(rows[0]).getByRole("link", { name: "Extend" })).toHaveAttribute("href", expect.stringMatching(/^\/reward\/extend\?id=000000000001&return=/));
        expect(within(rows[0]).getByRole("link", { name: "Airdrop" })).toHaveAttribute("href", expect.stringMatching(/^\/airdrop\?to=stakers&denom=.*&id=000000000001&return=/));
        const details = within(rows[0]).getByRole("link", { name: /DEX/ });
        expect(details).toHaveAttribute("href", `https://dex.example/staking/details?id=${encodeURIComponent("simple:000000000001")}`);
        expect(details).toHaveAttribute("target", "_blank");
        expect(details).toHaveAttribute("rel", "noopener noreferrer");
        // The LP shares' reward names what it stakes.
        expect(within(rows[1]).getByTestId("reward-spec")).toHaveTextContent("Stake ulp_tok_ubze · Unlock instant · Finished");
        expect(rows[1]).toHaveTextContent("1 BZE / day · 10 / 10 days");
        expect(within(rows[1]).queryByRole("link", { name: "Airdrop" })).not.toBeInTheDocument();
    });

    it("a running raffle shows its figures and the Burner link instead of Start raffle", async () => {
        m.raffles = [{ denom: DENOM, pot: "5000000", ticket_price: "1000000", chances: 10, ratio: "0.5", end_at: 10n }];
        await renderSettled();
        const running = await screen.findByTestId("raffle-running");
        // The raffle's contribution wording, shared with Burner and Communities: no "ticket".
        expect(running).toHaveTextContent("Contribution per entry");
        expect(running).not.toHaveTextContent(/ticket/i);
        expect(screen.queryByRole("link", { name: "Start raffle" })).not.toBeInTheDocument();
        expect(within(screen.getByTestId("raffle-item")).getByRole("link", { name: /Burner/ })).toHaveAttribute("href", BURNER_HREF);
    });
});
