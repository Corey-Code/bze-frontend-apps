import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import type { Dao, DaoControllerResponse } from "@bze/bze-ui-kit";

// DAO admins (BFE-387) on the token page's Permissions section and its Transfer admin dialog. The
// x/dao queries are mocked (BFE-369's functions); the dialog, the wizard tx hook and the lookup hooks are real.
type TxOpts = {
    onBroadcast?: (hash: string) => void;
    onSuccess?: (res: { txhash: string; height: number; code: number }) => void;
};

const m = vi.hoisted(() => ({
    tx: vi.fn(),
    supported: vi.fn(),
    byAddress: vi.fn(),
    controller: vi.fn(),
}));

const OWNER = "bze1uvr5nrhfgvukfgtz82ks9nr9qgvzllumd65n76";
const DAO_ADDRESS = "bze1sx6ep2vtlzsdj73tseeq3ydahqyt0ey2gs3tg0";
const PLAIN = "bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l";

vi.mock("next/navigation", () => ({
    usePathname: () => "/tokens/token",
    useSearchParams: () => new URLSearchParams(`denom=factory/${OWNER}/uhoney`),
}));
vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: OWNER }) }));
vi.mock("@/hooks/useFactoryTx", () => ({ useFactoryTx: () => ({ tx: m.tx }) }));
vi.mock("@/hooks/useTokenSetup", () => ({ useTokenSetup: () => ({ items: [], isLoading: false }) }));
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        useToast: () => ({ toast: { success: vi.fn() } }),
        useAssets: () => ({ assets: [{ denom: `factory/${OWNER}/uhoney`, ticker: "HONEY" }] }),
        useGasFeeEstimate: () => ({ amount: new BigNumber(0), displayAmount: new BigNumber(0), ticker: "TBZE", denom: "ubze", isNative: true, isLoading: false }),
        isDaoModuleSupported: m.supported,
        getDaoByAddress: m.byAddress,
        getDaoController: m.controller,
    };
});

import { PendingTxProvider, createPendingTxStore } from "@/contexts/pending-tx";
import { PermissionsSection, type PermissionsSectionProps } from "./permissions-section";
import { TransferAdminDialog } from "./transfer-admin-dialog";

const DENOM = `factory/${OWNER}/uhoney`;
const asset = { denom: DENOM, ticker: "HONEY", name: "Honey", decimals: 6, logo: "", supply: 1000000000n } as unknown as PermissionsSectionProps["asset"];

const dao = (over: Partial<Dao> = {}): Dao => ({
    id: "7",
    address: DAO_ADDRESS,
    admin: DAO_ADDRESS,
    pending_admin: "",
    type: "DAO_TYPE_STATIC_LIST",
    name: "Honey Guild",
    description: "",
    members: [],
    electorate: null,
    created_at: "0",
    admin_seq: "0",
    pending_admin_seq: "0",
    ...over,
} as unknown as Dao);

const controller = (over: Partial<DaoControllerResponse>): DaoControllerResponse => ({ controller: DAO_ADDRESS, end_reason: "SELF_OWNED", path: [DAO_ADDRESS], ...over });

function wrap({ children }: { children: ReactNode }) {
    let value: string | null = null;
    const store = createPendingTxStore({ read: () => value, write: (v) => { value = v; } });
    return (
        <ChakraProvider value={defaultSystem}>
            <PendingTxProvider store={store}>{children}</PendingTxProvider>
        </ChakraProvider>
    );
}

beforeEach(() => {
    localStorage.clear();
    m.tx.mockReset();
    m.tx.mockImplementation(async (_msgs: unknown, opts: TxOpts) => {
        opts.onBroadcast?.("ABCDEF0123456789");
        opts.onSuccess?.({ txhash: "ABCDEF0123456789", height: 42, code: 0 });
        return true;
    });
    m.supported.mockReset().mockResolvedValue(true);
    m.byAddress.mockReset().mockResolvedValue(null);
    m.controller.mockReset().mockResolvedValue(controller({}));
});

describe("Permissions section with a DAO admin", () => {
    const renderSection = (daoAdmin?: Dao) => render(
        <PermissionsSection
            asset={asset}
            isChecking={false}
            admin={DAO_ADDRESS}
            daoAdmin={daoAdmin}
            adminState="not-admin"
            supplyDisplay={new BigNumber(1000)}
            refreshAdmins={vi.fn(async () => {})}
        />,
        { wrapper: wrap },
    );

    it("a static-list DAO: its name and id, who votes, and the way to its page", () => {
        renderSection(dao());
        expect(screen.getByTestId("permissions-status")).toHaveTextContent("Admin: DAO Honey Guild (#7)");
        expect(screen.getByTestId("dao-admin-type")).toHaveTextContent("Voted by its members");
        expect(screen.getByRole("link", { name: "Open the DAO" })).toHaveAttribute("href", "https://dao.getbze.com/dao/7");
        expect(screen.queryByTestId("transfer-admin-item")).not.toBeInTheDocument();
    });

    it("a stake DAO names the staked token", () => {
        renderSection(dao({ type: "DAO_TYPE_STAKE", electorate: { sr_ids: [], dr_denom: DENOM } }));
        expect(screen.getByTestId("dao-admin-type")).toHaveTextContent("Voted by the stakers of HONEY");
    });

    it("a stake DAO of staking rewards only says so", () => {
        renderSection(dao({ type: "DAO_TYPE_STAKE", electorate: { sr_ids: ["1"], dr_denom: "" } }));
        expect(screen.getByTestId("dao-admin-type")).toHaveTextContent("Voted by the stakers of its staking rewards");
    });

    it("without a DAO (plain address, 501 node, failed lookup) it stays the address line", () => {
        renderSection(undefined);
        expect(screen.getByTestId("permissions-status")).toHaveTextContent(/^Admin: bze1sx/);
        expect(screen.queryByTestId("dao-admin-details")).not.toBeInTheDocument();
        expect(screen.queryByText("Open the DAO")).not.toBeInTheDocument();
    });
});

describe("Transfer admin dialog and DAOs", () => {
    const onClose = vi.fn();
    const renderDialog = (initialAddress?: string) => render(
        <TransferAdminDialog asset={asset} open onClose={onClose} onTransferred={vi.fn()} initialAddress={initialAddress} />,
        { wrapper: wrap },
    );
    const dialog = async () => within(await screen.findByRole("dialog", { name: "Transfer admin of HONEY" }));
    const enter = async (d: ReturnType<typeof within>, address: string) => {
        await userEvent.type(adminField(d), address);
    };
    const adminField = (d: ReturnType<typeof within>) => d.getByRole("textbox", { name: "Admin DAO or address" });
    const sentMsgs = () => m.tx.mock.calls[0][0] as { typeUrl: string; value: Record<string, unknown> }[];

    it("a DAO address shows its name, id, type and controller, then the extra review line; still one MsgChangeAdmin", async () => {
        m.byAddress.mockResolvedValue(dao());
        renderDialog();
        const d = await dialog();
        await enter(d, DAO_ADDRESS);

        expect(await d.findByTestId("dao-admin-summary")).toHaveTextContent("DAO Honey Guild (#7)");
        expect(d.getByTestId("dao-admin-type")).toHaveTextContent("Voted by its members");
        expect(await d.findByTestId("dao-admin-controller")).toHaveTextContent("Controlled by its voters");
        expect(d.queryByTestId("dao-address-hint")).not.toBeInTheDocument();
        expect(m.byAddress).toHaveBeenCalledWith(DAO_ADDRESS);
        expect(m.controller).toHaveBeenCalledWith("7");

        await userEvent.click(d.getByRole("button", { name: "Continue" }));
        expect(d.getByTestId("transfer-new-admin")).toHaveTextContent("DAO Honey Guild (#7)");
        expect(d.getByTestId("transfer-new-admin")).toHaveAttribute("title", DAO_ADDRESS);
        expect(d.getByTestId("dao-handover-note")).toHaveTextContent(/^From now on, changes to HONEY need this DAO: a proposal its voters pass\.$/);

        await userEvent.click(d.getByRole("button", { name: "Transfer admin" }));
        expect(sentMsgs()).toEqual([{
            typeUrl: "/bze.tokenfactory.MsgChangeAdmin",
            value: { creator: OWNER, denom: DENOM, newAdmin: DAO_ADDRESS },
        }]);
    });

    it.each([
        ["SELF_OWNED", DAO_ADDRESS, "Controlled by its voters"],
        ["ACCOUNT", PLAIN, "Controlled by bze1z3…qwg3l, which can act without this DAO's vote."],
        ["CYCLE", PLAIN, "Controlled by DAO bze1z3…qwg3l (its admins form a loop)"],
        ["DEPTH_CAP", PLAIN, "Controlled through a chain of more than 16 DAOs"],
    ] as const)("controller end reason %s", async (end_reason, who, line) => {
        m.byAddress.mockResolvedValue(dao());
        m.controller.mockResolvedValue(controller({ end_reason, controller: who }));
        renderDialog(DAO_ADDRESS);
        const d = await dialog();
        expect(await d.findByTestId("dao-admin-controller")).toHaveTextContent(line);
    });

    it("a DAO under another DAO names it and warns, also through a chain of several DAOs", async () => {
        const alpha = dao({ id: "1", name: "BZE Alpha Team", address: PLAIN, admin: PLAIN });
        m.byAddress.mockImplementation(async (a: string) => (a === DAO_ADDRESS ? dao({ admin: PLAIN }) : a === PLAIN ? alpha : null));
        m.controller.mockResolvedValue(controller({ end_reason: "SELF_OWNED", controller: PLAIN, path: [DAO_ADDRESS, OWNER, PLAIN] }));
        renderDialog(DAO_ADDRESS);
        const d = await dialog();
        expect(await d.findByTestId("dao-admin-controller")).toHaveTextContent("Controlled by DAO BZE Alpha Team (#1), which can act without this DAO's vote.");
        expect(m.byAddress).toHaveBeenCalledWith(PLAIN);
    });

    it("a failed name lookup of the controlling DAO shows its short address", async () => {
        m.byAddress.mockImplementation(async (a: string) => {
            if (a === DAO_ADDRESS) return dao({ admin: PLAIN });
            throw new Error("network");
        });
        m.controller.mockResolvedValue(controller({ end_reason: "SELF_OWNED", controller: PLAIN, path: [DAO_ADDRESS, PLAIN] }));
        renderDialog(DAO_ADDRESS);
        const d = await dialog();
        expect(await d.findByTestId("dao-admin-controller")).toHaveTextContent("Controlled by DAO bze1z3…qwg3l, which can act without this DAO's vote.");
    });

    it("the handover note names the admin above the DAO: Continue waits for its name, so no short address shows first", async () => {
        const alpha = dao({ id: "1", name: "BZE Alpha Team", address: PLAIN, admin: PLAIN });
        let releaseAlpha: (d: Dao | null) => void = () => {};
        const alphaAnswer = new Promise<Dao | null>((r) => { releaseAlpha = r; });
        m.byAddress.mockImplementation((a: string) => (a === DAO_ADDRESS ? Promise.resolve(dao({ admin: PLAIN })) : a === PLAIN ? alphaAnswer : Promise.resolve(null)));
        m.controller.mockResolvedValue(controller({ end_reason: "SELF_OWNED", controller: PLAIN, path: [DAO_ADDRESS, PLAIN] }));
        renderDialog(DAO_ADDRESS);
        const d = await dialog();
        expect(await d.findByTestId("dao-admin-summary")).toBeInTheDocument();
        await waitFor(() => expect(m.byAddress).toHaveBeenCalledWith(PLAIN));
        expect(d.getByRole("button", { name: "Continue" })).toBeDisabled();

        releaseAlpha(alpha);
        await waitFor(() => expect(d.getByRole("button", { name: "Continue" })).toBeEnabled());
        await userEvent.click(d.getByRole("button", { name: "Continue" }));
        expect(d.getByTestId("dao-handover-note")).toHaveTextContent(
            "From now on, changes to HONEY need this DAO: a proposal its voters pass, or its admin, DAO BZE Alpha Team (#1).",
        );
        expect(d.getByTestId("dao-handover-note")).not.toHaveTextContent("bze1z3");
    });

    it("in a chain A → B → C the note names B, the direct admin, and the controller line names C", async () => {
        const C = "bze13gzq40che93tgfm9kzmkpjamah5nj0j73pyhqk";
        const b = dao({ id: "2", name: "Middle Guild", address: PLAIN, admin: C });
        const c = dao({ id: "1", name: "BZE Alpha Team", address: C, admin: C });
        m.byAddress.mockImplementation(async (a: string) => (a === DAO_ADDRESS ? dao({ admin: PLAIN }) : a === PLAIN ? b : a === C ? c : null));
        m.controller.mockResolvedValue(controller({ end_reason: "SELF_OWNED", controller: C, path: [DAO_ADDRESS, PLAIN, C] }));
        renderDialog(DAO_ADDRESS);
        const d = await dialog();
        expect(await d.findByTestId("dao-admin-controller")).toHaveTextContent("Controlled by DAO BZE Alpha Team (#1), which can act without this DAO's vote.");
        await waitFor(() => expect(d.getByRole("button", { name: "Continue" })).toBeEnabled());
        await userEvent.click(d.getByRole("button", { name: "Continue" }));
        expect(d.getByTestId("dao-handover-note")).toHaveTextContent(
            "From now on, changes to HONEY need this DAO: a proposal its voters pass, or its admin, DAO Middle Guild (#2).",
        );
    });

    it("a typed DAO name that was not picked is no admin: no review, no Transfer", async () => {
        const search = {
            search: vi.fn(async () => ({ state: "ok" as const, items: [{ id: "7", name: "Honey Guild", address: DAO_ADDRESS, governed: "Governed by a member list" }] })),
            byAddress: vi.fn(async () => null),
        };
        render(
            <TransferAdminDialog asset={asset} open onClose={onClose} onTransferred={vi.fn()} daoSearch={search} />,
            { wrapper: wrap },
        );
        const d = await dialog();
        await userEvent.type(adminField(d), "Honey");
        expect(await d.findByTestId("admin-result-7")).toBeInTheDocument();
        await userEvent.click(d.getByRole("button", { name: "Continue" }));
        expect(d.getByText("Enter the new admin address.")).toBeInTheDocument();
        expect(d.getByRole("button", { name: "Continue" })).toBeDisabled();
        expect(d.queryByRole("button", { name: "Transfer admin" })).not.toBeInTheDocument();
        expect(m.tx).not.toHaveBeenCalled();
    });

    it("a DAO can be found by name, and the field keeps its address", async () => {
        const search = {
            search: vi.fn(async () => ({ state: "ok" as const, items: [{ id: "7", name: "Honey Guild", address: DAO_ADDRESS, governed: "Governed by a member list" }] })),
            byAddress: vi.fn(async (a: string) => (a === DAO_ADDRESS ? { id: "7", name: "Honey Guild", address: DAO_ADDRESS, governed: "Governed by a member list" } : null)),
        };
        m.byAddress.mockResolvedValue(dao());
        render(
            <TransferAdminDialog asset={asset} open onClose={onClose} onTransferred={vi.fn()} daoSearch={search} />,
            { wrapper: wrap },
        );
        const d = await dialog();
        await userEvent.type(adminField(d), "Honey");
        await userEvent.click(await d.findByTestId("admin-result-7"));
        expect(search.search).toHaveBeenCalledWith("Honey");
        expect(await d.findByTestId("admin-picked-name")).toHaveTextContent("Honey Guild");
        expect(d.queryByTestId("admin-dao-line")).not.toBeInTheDocument();
        expect(await d.findByTestId("dao-admin-summary")).toHaveTextContent("DAO Honey Guild (#7)");
        await waitFor(() => expect(d.getByRole("button", { name: "Continue" })).toBeEnabled());
        await userEvent.click(d.getByRole("button", { name: "Continue" }));
        await userEvent.click(d.getByRole("button", { name: "Transfer admin" }));
        expect(sentMsgs()[0].value).toEqual({ creator: OWNER, denom: DENOM, newAdmin: DAO_ADDRESS });
    });

    it("a failed controller lookup just omits the line", async () => {
        m.byAddress.mockResolvedValue(dao());
        m.controller.mockRejectedValue(new Error("boom"));
        renderDialog(DAO_ADDRESS);
        const d = await dialog();
        expect(await d.findByTestId("dao-admin-summary")).toBeInTheDocument();
        await waitFor(() => expect(m.controller).toHaveBeenCalled());
        expect(d.queryByTestId("dao-admin-controller")).not.toBeInTheDocument();
    });

    it("Continue and Transfer wait for the lookup, so the DAO note can't be skipped", async () => {
        let resolve: (d: Dao | null) => void = () => {};
        m.byAddress.mockReturnValue(new Promise<Dao | null>((r) => { resolve = r; }));
        renderDialog();
        const d = await dialog();
        await enter(d, DAO_ADDRESS);

        expect(await d.findByTestId("dao-checking")).toHaveTextContent("Checking address…");
        expect(d.getByRole("button", { name: "Continue" })).toBeDisabled();

        resolve(dao());
        expect(await d.findByTestId("dao-admin-summary")).toBeInTheDocument();
        await waitFor(() => expect(d.getByRole("button", { name: "Continue" })).toBeEnabled());
        await userEvent.click(d.getByRole("button", { name: "Continue" }));
        expect(d.getByTestId("dao-handover-note")).toBeInTheDocument();
    });

    it("typing another address makes the summary follow it", async () => {
        let resolveA: (d: Dao | null) => void = () => {};
        m.byAddress.mockImplementation((a: string) => a === DAO_ADDRESS ? new Promise<Dao | null>((r) => { resolveA = r; }) : Promise.resolve(null));
        renderDialog();
        const d = await dialog();
        const input = adminField(d);
        await userEvent.type(input, DAO_ADDRESS);
        await userEvent.clear(input);
        await userEvent.type(input, PLAIN);
        await waitFor(() => expect(m.byAddress).toHaveBeenCalledWith(PLAIN));
        resolveA(dao());
        await new Promise((r) => setTimeout(r, 20));
        expect(d.queryByTestId("dao-admin-summary")).not.toBeInTheDocument();
        await waitFor(() => expect(d.getByRole("button", { name: "Continue" })).toBeEnabled());
    });

    it("a prefilled address starts at the lookup", async () => {
        m.byAddress.mockResolvedValue(dao());
        renderDialog(DAO_ADDRESS);
        const d = await dialog();
        expect(await d.findByTestId("admin-picked-name")).toHaveTextContent("Honey Guild");
        expect(await d.findByTestId("dao-admin-summary")).toHaveTextContent("Honey Guild");
    });

    it("a plain address keeps the old flow, with the hint to paste a DAO's address", async () => {
        renderDialog();
        const d = await dialog();
        expect(await d.findByTestId("dao-address-hint")).toHaveTextContent("Hand HONEY to a DAO: search it by name or paste its address.");
        const create = d.getByTestId("create-dao-link");
        expect(create).toHaveTextContent("Create a DAO for HONEY");
        expect(create.getAttribute("href")).toContain(`/dao/new?denom=${encodeURIComponent(DENOM)}`);
        // the link navigates away: the dialog must not stay open on top of the next page
        onClose.mockClear();
        create.addEventListener("click", (e) => e.preventDefault()); // jsdom cannot navigate
        await userEvent.click(create);
        expect(onClose).toHaveBeenCalledTimes(1);
        await enter(d, PLAIN);
        await waitFor(() => expect(m.byAddress).toHaveBeenCalledWith(PLAIN));
        expect(d.queryByTestId("dao-admin-summary")).not.toBeInTheDocument();

        await userEvent.click(d.getByRole("button", { name: "Continue" }));
        expect(d.queryByTestId("dao-handover-note")).not.toBeInTheDocument();
        await userEvent.click(d.getByRole("button", { name: "Transfer admin" }));
        expect(sentMsgs()[0].value).toEqual({ creator: OWNER, denom: DENOM, newAdmin: PLAIN });
    });

    it("a v8.2.0 node (x/dao answers 501): no DAO wording, no lookup, the old flow", async () => {
        m.supported.mockResolvedValue(false);
        renderDialog();
        const d = await dialog();
        await enter(d, PLAIN);
        await waitFor(() => expect(m.supported).toHaveBeenCalled());
        expect(d.queryByTestId("dao-address-hint")).not.toBeInTheDocument();
        expect(m.byAddress).not.toHaveBeenCalled();

        await userEvent.click(d.getByRole("button", { name: "Continue" }));
        await userEvent.click(d.getByRole("button", { name: "Transfer admin" }));
        expect(sentMsgs()[0].value).toEqual({ creator: OWNER, denom: DENOM, newAdmin: PLAIN });
    });

    it("a failed lookup never blocks the transfer", async () => {
        m.byAddress.mockRejectedValue(new Error("network"));
        renderDialog();
        const d = await dialog();
        await enter(d, DAO_ADDRESS);
        expect(await d.findByTestId("dao-check-failed")).toHaveTextContent("Couldn't check whether this is a DAO.");
        await userEvent.click(d.getByRole("button", { name: "Continue" }));
        expect(d.queryByTestId("dao-handover-note")).not.toBeInTheDocument();
        await userEvent.click(d.getByRole("button", { name: "Transfer admin" }));
        expect(sentMsgs()[0].value).toEqual({ creator: OWNER, denom: DENOM, newAdmin: DAO_ADDRESS });
    });
});
