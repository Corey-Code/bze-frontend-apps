import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import type { MetadataSDKType } from "@bze/bzejs/cosmos/bank/v1beta1/bank";
import type { AdminAccess } from "./action-group";

// The "Name and description" row of the token page: "Edit" opens the admin's form, "View" the card.
const m = vi.hoisted(() => ({ tx: vi.fn() }));
vi.mock("@/hooks/useFactoryTx", () => ({ useFactoryTx: () => ({ tx: m.tx }) }));
vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: "bze1owner" }) }));
vi.mock("@/hooks/useFactoryContext", () => ({ useFactoryContext: () => ({ refreshAssetsAfterTx: vi.fn() }) }));
vi.mock("@/hooks/useRegistryListing", () => ({ useRegistryListing: () => ({ status: "not-listed" }) }));
vi.mock("@/components/manage/brand-kit-card", () => ({ BrandKitCard: () => null }));
vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...(await importActual<typeof import("@bze/bze-ui-kit")>()),
    useAssets: () => ({ assets: [] }),
}));
vi.mock("@/hooks/useTokenMetadata", () => ({
    useTokenMetadata: () => ({
        metadata: {
            name: "Honey",
            description: "Sweet",
            base: DENOM,
            display: "honey",
            symbol: "HONEY",
            denom_units: [{ denom: DENOM, exponent: 0, aliases: [] }, { denom: "honey", exponent: 6, aliases: [] }],
            uri: "",
            uri_hash: "",
        } as MetadataSDKType,
        isLoading: false,
        refresh: vi.fn(),
    }),
}));

import { DetailsGroup } from "./details-group";

const DENOM = "factory/bze1owner/uhoney";
const asset = { denom: DENOM, ticker: "HONEY", name: "Honey", decimals: 6, logo: "" } as never;
const back = { href: `/tokens/token?denom=${DENOM}`, label: "HONEY" };
const wrapper = ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>;

const show = (access: AdminAccess) => {
    render(<DetailsGroup asset={asset} access={access} back={back} />, { wrapper });
    return within(screen.getByTestId("metadata-item"));
};

beforeEach(() => m.tx.mockReset());

describe("Name and description row", () => {
    it("is titled Name and description", () => {
        const row = show("not-admin");
        expect(row.getByText("Name and description")).toBeInTheDocument();
        expect(screen.queryByText("Name, logo, description")).not.toBeInTheDocument();
    });

    it("admin: Edit opens the card on the form, Close closes it", async () => {
        const row = show("admin");
        expect(row.queryByRole("button", { name: "View" })).not.toBeInTheDocument();
        await userEvent.click(row.getByRole("button", { name: "Edit" }));

        expect(row.getByRole("textbox", { name: "Name" })).toHaveValue("Honey");
        expect(row.getByRole("textbox", { name: "Description" })).toHaveValue("Sweet");

        await userEvent.click(row.getByRole("button", { name: "Close" }));
        expect(row.queryByTestId("metadata-card")).not.toBeInTheDocument();
        expect(row.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    });

    it("admin: the saved line stays until the card is closed", async () => {
        m.tx.mockImplementation(async (_msgs, opts) => { opts?.onSuccess?.({ txhash: "HASH1", height: 10 }); return true; });
        const row = show("admin");
        await userEvent.click(row.getByRole("button", { name: "Edit" }));
        const description = row.getByRole("textbox", { name: "Description" });
        await userEvent.clear(description);
        await userEvent.type(description, "Sweeter");
        await userEvent.click(row.getByRole("button", { name: "Review changes" }));
        await userEvent.click(row.getByRole("button", { name: "Save on-chain" }));
        expect(row.getByTestId("metadata-saved")).toHaveTextContent("Saved on-chain · View transaction");

        await userEvent.click(row.getByRole("button", { name: "Close" }));
        await userEvent.click(row.getByRole("button", { name: "Edit" }));
        expect(row.queryByTestId("metadata-saved")).not.toBeInTheDocument();
    });

    it.each(["not-admin", "renounced", "checking", "unknown"] as const)("%s: View opens the card read-only", async (access) => {
        const row = show(access);
        expect(row.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
        await userEvent.click(row.getByRole("button", { name: "View" }));

        expect(row.getByTestId("metadata-card")).toHaveTextContent("Sweet");
        expect(row.queryByRole("textbox")).not.toBeInTheDocument();
        expect(row.getByRole("button", { name: "Close" })).toBeInTheDocument();
    });
});
