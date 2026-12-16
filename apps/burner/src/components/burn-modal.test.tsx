import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";

const ASSETS: Record<string, { denom: string; ticker: string; name: string; decimals: number }> = {
    ubze: { denom: "ubze", ticker: "BZE", name: "BeeZee", decimals: 6 },
    "ibc/ABC": { denom: "ibc/ABC", ticker: "ATOM", name: "Atom", decimals: 6 },
    "factory/x/uhoney": { denom: "factory/x/uhoney", ticker: "HONEY", name: "Honey", decimals: 6 },
    "ulp_1": { denom: "ulp_1", ticker: "LP1", name: "LP One", decimals: 6 },
};

// Message type URLs on the x/circuit disable list.
const pausedMock = vi.hoisted(() => ({ urls: [] as string[] }));
// The wallet's balance of the selected coin (base units), the tx sender and the toast.
const walletMock = vi.hoisted(() => ({ balance: "5000000" }));
const { txMock, clickableSuccess, openExternalLink } = vi.hoisted(() => ({
    txMock: vi.fn(),
    clickableSuccess: vi.fn(),
    openExternalLink: vi.fn(),
}));

vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: "bze1me" }) }));
vi.mock("@/components/ui/asset_logo", () => ({ AssetLogo: () => null }));
vi.mock("@/components/ui/burner/dialog", () => ({
    BurnerDialog: ({ title, children, footer }: { title: string; children: ReactNode; footer: ReactNode }) => <div><h2>{title}</h2>{children}{footer}</div>,
    CoinRow: () => null,
    InsetRow: ({ label, children }: { label: string; children: ReactNode }) => <div data-testid="inset-row">{label} {children}</div>,
}));
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        useAssets: () => ({ getAsset: (d: string) => ASSETS[d], denomDecimals: () => 6 }),
        useBalances: () => ({ assetsBalances: Object.values(ASSETS).map(a => ({ ...a, amount: new BigNumber(5_000_000) })) }),
        useBalance: () => ({ balance: { amount: new BigNumber(walletMock.balance) } }),
        useMaxSpendable: () => ({ inputValue: "5" }),
        useCanAffordTx: () => ({ canAfford: true }),
        useToast: () => ({ toast: { error: vi.fn(), clickableSuccess } }),
        useBZETx: () => ({ tx: txMock }),
        openExternalLink,
        usePausedMessages: (urls: string[]) => {
            const paused = urls.filter(u => pausedMock.urls.includes(u));
            return { paused, isPaused: paused.length > 0 };
        },
    };
});

import { prettyAmount } from "@bze/bze-ui-kit";
import { BurnModal } from "./burn-modal";

const renderModal = (preselectedCoin?: string) =>
    render(<BurnModal isOpen onClose={vi.fn()} preselectedCoin={preselectedCoin}/>, {
        wrapper: ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>,
    });

beforeEach(() => {
    pausedMock.urls = [];
    walletMock.balance = "5000000";
    txMock.mockReset();
    clickableSuccess.mockReset();
    openExternalLink.mockReset();
    // jsdom lacks what Chakra's Select (zag) touches when it opens.
    Element.prototype.scrollTo = vi.fn();
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

describe("BurnModal wording", () => {
    it("uses Lock wording for a preselected IBC coin", () => {
        renderModal("ibc/ABC");

        expect(screen.getByRole("heading", { name: "Lock ATOM" })).toBeInTheDocument();
        expect(screen.getByText("Amount of ATOM to Lock")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Lock it!/ })).toBeInTheDocument();
        expect(screen.getByText("Warning: locked forever")).toBeInTheDocument();
        expect(screen.queryByText(/Burn it!/)).not.toBeInTheDocument();
    });

    it("keeps Burn wording for a preselected native coin", () => {
        renderModal("ubze");

        expect(screen.getByRole("heading", { name: "Burn BZE" })).toBeInTheDocument();
        expect(screen.getByText("Amount of BZE to Burn")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Burn it!/ })).toBeInTheDocument();
        expect(screen.getByText("Warning: No Take-Backs!")).toBeInTheDocument();
    });

    it("starts with Burn wording and switches to Lock wording when an IBC coin is picked", async () => {
        const { default: userEvent } = await import("@testing-library/user-event");
        const user = userEvent.setup();
        renderModal();

        expect(screen.getByRole("heading", { name: "Burn your tokens" })).toBeInTheDocument();
        expect(screen.getByText("Select Token to Burn")).toBeInTheDocument();

        await user.click(screen.getByRole("combobox"));
        await user.click(await screen.findByText(/ATOM - /));

        expect(screen.getByRole("heading", { name: "Lock your tokens" })).toBeInTheDocument();
        expect(screen.getByText("Select Token to Lock")).toBeInTheDocument();
        expect(screen.getByText("Amount of ATOM to Lock")).toBeInTheDocument();
    });
});

describe("BurnModal, Burn or Lock by the chain's rule", () => {
    it("uses Lock wording for an LP coin, with the locked-forever story", () => {
        renderModal("ulp_1");

        expect(screen.getByRole("heading", { name: "Lock LP1" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Lock it!/ })).toBeInTheDocument();
        expect(screen.getByText("Locked forever: no one can take them back. If the coin has a BZE pool, small parts can be added to it as liquidity, which stays locked too.")).toBeInTheDocument();
    });

    it("tells the same story for an IBC coin", () => {
        renderModal("ibc/ABC");

        expect(screen.getByText(/^Locked forever: no one can take them back\./)).toBeInTheDocument();
        expect(screen.queryByText(/lock address/)).not.toBeInTheDocument();
    });

    it("uses Burn wording for a factory token", () => {
        renderModal("factory/x/uhoney");

        expect(screen.getByRole("heading", { name: "Burn HONEY" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Burn it!/ })).toBeInTheDocument();
    });
});

describe("BurnModal available balance", () => {
    it("formats the balance like the coin picker", () => {
        walletMock.balance = "1234567891000"; // 1,234,567.891 BZE
        renderModal("ubze");

        expect(screen.getByTestId("inset-row")).toHaveTextContent(`Available Balance: ${prettyAmount(new BigNumber("1234567.891"))} BZE`);
        expect(screen.getByTestId("inset-row")).not.toHaveTextContent("1234567.891");
    });

    it("keeps MAX at the exact spendable amount", async () => {
        const { fireEvent } = await import("@testing-library/react");
        renderModal("ubze");
        fireEvent.click(screen.getByRole("button", { name: "MAX" }));

        expect(screen.getByPlaceholderText("0.00 BZE")).toHaveValue("5");
    });
});

describe("BurnModal success toast", () => {
    const submit = async (denom: string, ticker: string, amount: string) => {
        const { fireEvent, waitFor } = await import("@testing-library/react");
        txMock.mockImplementation(async (_msgs: unknown, options: { onSuccess?: (res: { txhash: string }) => void }) => {
            options.onSuccess?.({ txhash: "HASH1" });
            return true;
        });
        renderModal(denom);
        fireEvent.change(screen.getByPlaceholderText(`0.00 ${ticker}`), { target: { value: amount } });
        fireEvent.click(screen.getByRole("button", { name: /it!/ }));
        await waitFor(() => expect(clickableSuccess).toHaveBeenCalledTimes(1));
    };

    it("turns the generic toast off and says Burned 1 BZE with the explorer link", async () => {
        await submit("ubze", "BZE", "1");

        expect(txMock).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ successToast: false }));
        expect(clickableSuccess).toHaveBeenCalledWith("Burned", expect.any(Function), "View on Explorer", `Burned ${prettyAmount(new BigNumber("1"))} BZE`);

        clickableSuccess.mock.calls[0][1]();
        expect(openExternalLink).toHaveBeenCalledWith(expect.stringContaining("HASH1"));
    });

    it("says Locked for a coin the chain locks", async () => {
        await submit("ibc/ABC", "ATOM", "2.5");

        expect(clickableSuccess).toHaveBeenCalledWith("Locked", expect.any(Function), "View on Explorer", `Locked ${prettyAmount(new BigNumber("2.5"))} ATOM`);
    });
});

describe("BurnModal with the burn message paused", () => {
    const NOTICE = "This action is paused on BeeZee for now.";
    const fill = async () => {
        const { fireEvent } = await import("@testing-library/react");
        fireEvent.change(screen.getByPlaceholderText("0.00 BZE"), { target: { value: "1" } });
    };

    it("shows the notice and disables Burn it! when MsgFundBurner is on the disable list", async () => {
        pausedMock.urls = ["/bze.burner.MsgFundBurner"];
        renderModal("ubze");
        await fill();

        expect(screen.getByText(NOTICE)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Burn it!/ })).toBeDisabled();
    });

    it("is unchanged when another message type is paused", async () => {
        pausedMock.urls = ["/bze.burner.MsgJoinRaffle"];
        renderModal("ubze");
        await fill();

        expect(screen.queryByText(NOTICE)).toBeNull();
        expect(screen.getByRole("button", { name: /Burn it!/ })).toBeEnabled();
    });

    it("is unchanged when nothing is paused", async () => {
        renderModal("ubze");
        await fill();

        expect(screen.queryByText(NOTICE)).toBeNull();
        expect(screen.getByRole("button", { name: /Burn it!/ })).toBeEnabled();
    });
});

// A guard, not proof of the clipping fix: jsdom has no layout and BurnerDialog is mocked, so the
// clipping itself is never exercised here. It keeps the list's max height tied to the room the
// popper measured. The Burner dialog scrolls inside, so its positioner clips anything past the
// screen edge, and a list with a fixed 24rem height hid its last coins on short screens.
describe("BurnModal coin picker", () => {
    it("keeps the coin list's max height tied to --available-height", async () => {
        const { fireEvent } = await import("@testing-library/react");
        renderModal();
        fireEvent.click(screen.getByRole("combobox"));

        expect(getComputedStyle(screen.getByRole("listbox", { hidden: true })).maxHeight).toContain("var(--available-height");
    });
});
