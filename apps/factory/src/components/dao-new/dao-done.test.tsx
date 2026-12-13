import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import type { Asset } from "@bze/bze-ui-kit";

// Both DAO Done screens with their collaborators mocked: the wallet, the token's admin read, the
// transfer dialog and the router. DoneScreen and the next steps are real.
const h = vi.hoisted(() => ({ wallet: "bze1me", admin: undefined as string | undefined }));
vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: h.wallet }) }));
vi.mock("@/hooks/useDenomAdmin", () => ({ useDenomAdmin: () => ({ admin: h.admin, mintable: true, isLoading: false, refresh: vi.fn() }) }));
vi.mock("@/hooks/useNavigation", () => ({ useNavigation: () => ({ navigate: vi.fn() }) }));
vi.mock("@/components/guided", () => ({ useReturnTo: () => undefined }));
vi.mock("@/components/token-page/transfer-admin-dialog", () => ({
    TransferAdminDialog: ({ initialAddress }: { initialAddress?: string }) => <div data-testid="transfer-dialog">{initialAddress}</div>,
}));
vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...await importActual<typeof import("@bze/bze-ui-kit")>(),
    getDaoApp: () => ({ href: "https://dao.test" }),
    useToast: () => ({ toast: { success: vi.fn() } }),
}));

import { DaoDone } from "./dao-done";
import { MemberDaoDone } from "./member-dao-done";

const HONEY = "factory/bze1creator/uhoney";
const asset = { denom: HONEY, ticker: "HONEY", name: "Honey", decimals: 6, type: "Factory" } as unknown as Asset;
const created = { id: "9", address: "bze1newdao", txHash: "ABCD" };

const wrapper = ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>;
const recommendedCard = () => screen.getByRole("article", { name: "Recommended next" });
const moreCards = () => within(screen.getByTestId("done-more"));

beforeEach(() => {
    h.wallet = "bze1me";
    h.admin = undefined;
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => vi.unstubAllGlobals());

describe("DaoDone (stakers DAO)", () => {
    it("the token's admin: the recommended card hands the token to the DAO; Open the DAO and Make a proposal follow", async () => {
        h.admin = "bze1me";
        render(<DaoDone asset={asset} created={created} />, { wrapper });

        expect(screen.getByRole("heading", { name: /What's next/ })).toBeInTheDocument();
        await userEvent.click(within(recommendedCard()).getByRole("button", { name: "Hand HONEY to this DAO" }));
        expect(screen.getByTestId("transfer-dialog")).toHaveTextContent("bze1newdao");

        expect(moreCards().getByRole("link", { name: "Open the DAO" })).toHaveAttribute("href", "https://dao.test/dao/9");
        expect(moreCards().getByRole("link", { name: "Make a proposal" })).toHaveAttribute("href", "https://dao.test/dao/9/propose");
        expect(screen.queryByRole("link", { name: "Fund the treasury" })).not.toBeInTheDocument();
        // the card replaces the small button that was in the text
        expect(screen.getAllByRole("button", { name: "Hand HONEY to this DAO" })).toHaveLength(1);
    });

    it("anyone else: Open the DAO recommended, then Fund the treasury and Make a proposal, no hand-over", () => {
        h.admin = "bze1someoneelse";
        render(<DaoDone asset={asset} created={created} />, { wrapper });

        expect(within(recommendedCard()).getByRole("link", { name: "Open the DAO" })).toHaveAttribute("href", "https://dao.test/dao/9");
        expect(moreCards().getByRole("link", { name: "Fund the treasury" })).toHaveAttribute("href", "https://dao.test/dao/9");
        expect(moreCards().getByRole("link", { name: "Make a proposal" })).toHaveAttribute("href", "https://dao.test/dao/9/propose");
        expect(screen.queryByRole("button", { name: /Hand HONEY/ })).not.toBeInTheDocument();
    });
});

describe("MemberDaoDone", () => {
    it("recommends Open the DAO, then Fund the treasury and Make a proposal", () => {
        render(<MemberDaoDone created={created} />, { wrapper });

        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Your DAO is live.");
        expect(within(recommendedCard()).getByRole("link", { name: "Open the DAO" })).toHaveAttribute("href", "https://dao.test/dao/9");
        expect(moreCards().getByRole("link", { name: "Fund the treasury" })).toHaveAttribute("href", "https://dao.test/dao/9");
        expect(moreCards().getByRole("link", { name: "Make a proposal" })).toHaveAttribute("href", "https://dao.test/dao/9/propose");
        expect(screen.queryByRole("button", { name: /to this DAO/ })).not.toBeInTheDocument();
    });

    it("draws a DAO icon as its avatar, not a token logo", () => {
        render(<MemberDaoDone created={created} />, { wrapper });
        const avatar = screen.getByTestId("done-avatar");
        expect(within(avatar).getByTestId("done-avatar-icon")).toBeInTheDocument();
        expect(within(avatar).queryByTestId("token-letter-disc")).toBeNull();
    });
});
