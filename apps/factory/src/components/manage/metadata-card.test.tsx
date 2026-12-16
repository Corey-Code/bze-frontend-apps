import { describe, it, expect, vi, beforeEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import type { MetadataSDKType } from "@bze/bzejs/cosmos/bank/v1beta1/bank";
import type { Asset } from "@bze/bze-ui-kit";
import type { AdminState } from "@/lib/workspace";

// The card with the tx layer and wallet stubbed: it asserts the modes and the message it builds.
const m = vi.hoisted(() => ({
    tx: vi.fn(),
    // The app's listed tokens, for the identity check on the new name.
    assets: [] as { denom: string; ticker: string; name: string; verified: boolean; type?: string }[],
}));
vi.mock("@/hooks/useFactoryTx", () => ({ useFactoryTx: () => ({ tx: m.tx }) }));
vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: "bze1owner" }) }));
vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...(await importActual<typeof import("@bze/bze-ui-kit")>()),
    useAssets: () => ({ assets: m.assets }),
}));

import { MetadataCard } from "./metadata-card";

const DENOM = "factory/bze1owner/utok";
const asset = { denom: DENOM, ticker: "TOK", name: "Tok", decimals: 6, logo: "" } as unknown as Asset;
const onChain: MetadataSDKType = {
    description: "The old one",
    denom_units: [
        { denom: DENOM, exponent: 0, aliases: ["utok"] },
        { denom: "tok", exponent: 6, aliases: [] },
    ],
    base: DENOM,
    display: "tok",
    name: "Tok",
    symbol: "TOK",
    uri: "ipfs://logo",
    uri_hash: "h",
};

type CardOpts = { metadata?: MetadataSDKType; isLoading?: boolean; startInEdit?: boolean };

const card = (access: AdminState, opts: CardOpts, onSaved: () => void) => {
    const metadata = "metadata" in opts ? opts.metadata : onChain;
    return (
        <ChakraProvider value={defaultSystem}>
            <MetadataCard
                asset={asset}
                metadata={metadata}
                isLoading={opts.isLoading ?? false}
                access={access}
                onSaved={onSaved}
                startInEdit={opts.startInEdit}
            />
        </ChakraProvider>
    );
};

const renderCard = (access: AdminState, opts: CardOpts = {}) => {
    const onSaved = vi.fn();
    const view = render(card(access, opts, onSaved));
    return Object.assign(onSaved, { rerender: (next: CardOpts) => view.rerender(card(access, next, onSaved)) });
};

const saveNewName = async (newName: string) => {
    const name = screen.getByRole("textbox", { name: "Name" });
    await userEvent.clear(name);
    await userEvent.type(name, newName);
    await userEvent.click(screen.getByRole("button", { name: "Review changes" }));
    await userEvent.click(screen.getByRole("button", { name: "Save on-chain" }));
};

beforeEach(() => {
    m.assets = [];
    m.tx.mockReset();
    m.tx.mockImplementation(async (_msgs, opts) => { opts?.onSuccess?.({ txhash: "HASH1", height: 10 }); return true; });
});

describe("MetadataCard", () => {
    it("shows what wallets show with the fixed fields", () => {
        renderCard("admin");
        const card = within(screen.getByRole("region", { name: "What wallets show" }));
        expect(card.getByText("Tok")).toBeInTheDocument();
        expect(card.getByText("TOK")).toBeInTheDocument();
        expect(card.getByText("The old one")).toBeInTheDocument();
        expect(card.getByText(DENOM)).toBeInTheDocument();
        expect(card.queryByText("The ticker, token ID and decimals can never change.")).not.toBeInTheDocument();
    });

    it("edits in place, reviews old → new and saves from the on-chain metadata", async () => {
        const onSaved = renderCard("admin");
        await userEvent.click(screen.getByRole("button", { name: "Edit" }));

        const review = screen.getByRole("button", { name: "Review changes" });
        expect(review).toBeDisabled();
        expect(screen.getByText("Nothing changed yet.")).toBeInTheDocument();

        const name = screen.getByRole("textbox", { name: "Name" });
        await userEvent.clear(name);
        await userEvent.type(name, "Tok Coin");
        const description = screen.getByRole("textbox", { name: "Description" });
        await userEvent.clear(description);
        await userEvent.type(description, "New words");
        expect(screen.getByTestId("metadata-description-counter")).toHaveTextContent("9 / 512");
        await userEvent.click(review);

        const nameDiff = within(screen.getByTestId("metadata-diff-name"));
        expect(nameDiff.getByText("Tok")).toHaveStyle({ textDecoration: "line-through" });
        expect(nameDiff.getByText("Tok Coin")).toBeInTheDocument();
        expect(within(screen.getByTestId("metadata-diff-description")).getByText("The old one")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Save on-chain" }));
        const [[msg]] = m.tx.mock.calls[0];
        expect(msg.typeUrl).toBe("/bze.tokenfactory.MsgSetDenomMetadata");
        expect(msg.value).toMatchObject({
            creator: "bze1owner",
            metadata: {
                name: "Tok Coin",
                description: "New words",
                base: DENOM,
                display: "tok",
                symbol: "TOK",
                uri: "ipfs://logo",
                uriHash: "h",
                denomUnits: [{ denom: DENOM, exponent: 0, aliases: ["utok"] }, { denom: "tok", exponent: 6, aliases: [] }],
            },
        });
        expect(onSaved).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    });

    it("blocks review on an invalid name and goes Back from review to the form", async () => {
        renderCard("admin");
        await userEvent.click(screen.getByRole("button", { name: "Edit" }));
        const name = screen.getByRole("textbox", { name: "Name" });
        await userEvent.clear(name);
        await userEvent.type(name, "X");
        expect(screen.getByRole("button", { name: "Review changes" })).toBeDisabled();

        await userEvent.type(name, "Y");
        await userEvent.click(screen.getByRole("button", { name: "Review changes" }));
        await userEvent.click(screen.getByRole("button", { name: "Back" }));
        expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("XY");
    });

    it("blocks the native token's name, like the create wizard", async () => {
        renderCard("admin");
        await userEvent.click(screen.getByRole("button", { name: "Edit" }));
        const name = screen.getByRole("textbox", { name: "Name" });
        await userEvent.clear(name);
        await userEvent.type(name, " beezee ");
        await userEvent.tab();
        expect(screen.getByText("BeeZee is the name of the chain's native token. Pick another one.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Review changes" })).toBeDisabled();
    });

    it("warns, without blocking, when the new name is a verified token's or a pool share's", async () => {
        m.assets = [
            { denom: "factory/bze1x/uvdl", ticker: "VDL", name: "Vidulum", verified: true },
            { denom: "ulp_ibc/ATOM_ubze", ticker: "ATOM/BZE LP", name: "ATOM/BZE LP Shares", verified: true, type: "LP" },
        ];
        renderCard("admin");
        await userEvent.click(screen.getByRole("button", { name: "Edit" }));
        const name = screen.getByRole("textbox", { name: "Name" });
        await userEvent.clear(name);
        await userEvent.type(name, "vidulum");
        expect(screen.getByText("Vidulum is already the name of VDL (verified). Holders may confuse the two.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Review changes" })).toBeEnabled();

        await userEvent.clear(name);
        await userEvent.type(name, "ATOM/BZE LP Shares");
        expect(screen.getByText("ATOM/BZE LP Shares is already the name of a BZE pool share. Holders may confuse the two.")).toBeInTheDocument();
        expect(screen.queryByText(/\(verified\)/)).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Review changes" })).toBeEnabled();
    });

    it("never warns a verified token against its own current name", async () => {
        m.assets = [{ denom: DENOM, ticker: "TOK", name: "Tok", verified: true }];
        renderCard("admin");
        await userEvent.click(screen.getByRole("button", { name: "Edit" }));
        const name = screen.getByRole("textbox", { name: "Name" });
        expect(name).toHaveValue("Tok");
        await userEvent.clear(name);
        await userEvent.type(name, "TOK");
        expect(screen.queryByText(/Holders may confuse the two/)).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Review changes" })).toBeEnabled();
    });

    it("checks the name only when it changes: an old native name doesn't block a description edit", async () => {
        renderCard("admin", { metadata: { ...onChain, name: "BeeZee" } });
        await userEvent.click(screen.getByRole("button", { name: "Edit" }));
        const name = screen.getByRole("textbox", { name: "Name" });
        expect(name).toHaveValue("BeeZee");
        await userEvent.click(name);
        await userEvent.tab();
        const description = screen.getByRole("textbox", { name: "Description" });
        await userEvent.clear(description);
        await userEvent.type(description, "New words");
        expect(screen.queryByText(/native token/)).not.toBeInTheDocument();
        expect(screen.queryByText(/Holders may confuse the two/)).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Review changes" })).toBeEnabled();
    });

    it("doesn't warn while an unchanged name matches a verified token or a pool share", async () => {
        m.assets = [
            { denom: "factory/bze1x/uvdl", ticker: "VDL", name: "Vidulum", verified: true },
            { denom: "ulp_ibc/ATOM_ubze", ticker: "ATOM/BZE LP", name: "ATOM/BZE LP Shares", verified: true, type: "LP" },
        ];
        for (const current of ["Vidulum", "ATOM/BZE LP Shares"]) {
            renderCard("admin", { metadata: { ...onChain, name: current } });
            await userEvent.click(screen.getByRole("button", { name: "Edit" }));
            expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue(current);
            expect(screen.queryByText(/Holders may confuse the two/)).not.toBeInTheDocument();
            cleanup();
        }
    });

    it("saves the wizard's layout when the token has no metadata", async () => {
        renderCard("admin", { metadata: undefined });
        await userEvent.click(screen.getByRole("button", { name: "Edit" }));
        await userEvent.type(screen.getByRole("textbox", { name: "Description" }), "First words");
        await userEvent.click(screen.getByRole("button", { name: "Review changes" }));
        await userEvent.click(screen.getByRole("button", { name: "Save on-chain" }));

        const [[msg]] = m.tx.mock.calls[0];
        expect(msg.value.metadata).toMatchObject({
            name: "Tok",
            description: "First words",
            base: DENOM,
            display: "tok",
            symbol: "TOK",
            uri: "",
            denomUnits: [{ denom: DENOM, exponent: 0, aliases: ["utok"] }, { denom: "tok", exponent: 6, aliases: [] }],
        });
    });

    it("after a save says so with the transaction, keeps the toast, and clears the line on Edit", async () => {
        renderCard("admin");
        expect(screen.queryByTestId("metadata-saved")).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Edit" }));
        await saveNewName("Tok Coin");

        const saved = screen.getByTestId("metadata-saved");
        expect(saved).toHaveTextContent("Saved on-chain · View transaction");
        const link = within(saved).getByRole("link", { name: "View transaction" });
        expect(link.getAttribute("href")).toMatch(/\/txs\/HASH1$/);
        expect(link).toHaveAttribute("target", "_blank");
        // ui-kit's success toast is not switched off.
        expect(m.tx.mock.calls[0][1]).not.toHaveProperty("successToast", false);
        expect(m.tx.mock.calls[0][1]).not.toHaveProperty("toasts", false);

        await userEvent.click(screen.getByRole("button", { name: "Edit" }));
        expect(screen.queryByTestId("metadata-saved")).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(screen.queryByTestId("metadata-saved")).not.toBeInTheDocument();
    });

    it("shows no saved line when the transaction does not go through", async () => {
        m.tx.mockImplementation(async () => false);
        renderCard("admin");
        await userEvent.click(screen.getByRole("button", { name: "Edit" }));
        await saveNewName("Tok Coin");
        expect(screen.queryByTestId("metadata-saved")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Save on-chain" })).toBeInTheDocument();
    });

    it("startInEdit opens the admin's form at once with the on-chain values", () => {
        renderCard("admin", { startInEdit: true });
        expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Tok");
        expect(screen.getByRole("textbox", { name: "Description" })).toHaveValue("The old one");
        expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    });

    it("startInEdit waits for the metadata, then opens the form once", async () => {
        const onSaved = renderCard("admin", { startInEdit: true, isLoading: true, metadata: undefined });
        expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

        onSaved.rerender({ startInEdit: true, isLoading: false });
        expect(screen.getByRole("textbox", { name: "Description" })).toHaveValue("The old one");

        await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
        onSaved.rerender({ startInEdit: true, isLoading: false });
        expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    });

    it("startInEdit is ignored for anyone but the admin", () => {
        renderCard("not-admin", { startInEdit: true });
        expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
        expect(screen.queryByRole("button")).not.toBeInTheDocument();
    });

    it.each(["renounced", "not-admin", "unknown"] as const)("%s: read-only", (access) => {
        renderCard(access);
        expect(screen.queryByRole("button")).not.toBeInTheDocument();
        expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
        if (access === "renounced") {
            expect(screen.getByTestId("metadata-frozen")).toHaveTextContent(/^Frozen$/);
        } else {
            expect(screen.queryByTestId("metadata-frozen")).not.toBeInTheDocument();
        }
    });
});
