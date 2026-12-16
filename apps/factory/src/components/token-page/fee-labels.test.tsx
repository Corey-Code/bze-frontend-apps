import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";

// The mint and fee-settings forms show the gas-table fee of their one message (0.02 TBZE).
vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: "bze1admin" }) }));
vi.mock("@/hooks/useFactoryTx", () => ({ useFactoryTx: () => ({ tx: vi.fn() }) }));
vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...(await importActual<typeof import("@bze/bze-ui-kit")>()),
    useMaxSpendable: () => ({
        gasFee: { denom: "ubze", amount: new BigNumber(20000), displayAmount: new BigNumber("0.02"), ticker: "TBZE", isLoading: false },
    }),
}));

import { MintForm } from "./mint-form";
import { FeeSettingsForm } from "./fee-settings-form";
import { DEFAULT_FEE_SETTINGS } from "@/lib/denom-config";

const asset = { denom: "factory/bze1admin/honey", ticker: "HONEY", decimals: 6, name: "Honey" } as never;
const wrapper = ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>;

describe("token page forms network fee", () => {
    it("mint labels the gas-table fee as a ceiling", () => {
        render(<MintForm asset={asset} currentSupply={new BigNumber(1000)} onDone={vi.fn()} />, { wrapper });
        expect(screen.getByTestId("mint-fee")).toHaveTextContent("Network fee: up to 0.02 TBZE");
    });

    it("fee settings labels the gas-table fee as a ceiling", () => {
        render(<FeeSettingsForm asset={asset} current={DEFAULT_FEE_SETTINGS} onDone={vi.fn()} />, { wrapper });
        expect(screen.getByTestId("fee-settings-fee")).toHaveTextContent("Network fee: up to 0.02 TBZE");
    });
});
