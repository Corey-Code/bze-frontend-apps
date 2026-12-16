import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import type { GovProposal } from "@bze/bze-ui-kit";
import { WhatItDoes } from "./what-it-does";

const proposal = (...messages: Record<string, unknown>[]) => ({ id: "9", status: "PROPOSAL_STATUS_PASSED", messages }) as unknown as GovProposal;
const resolve = (denom: string) => (denom === "factory/bze1x/HONEY" ? { ticker: "HONEY", decimals: 6 } : undefined);

const renderIt = (p: GovProposal) => render(<ChakraProvider value={defaultSystem}><WhatItDoes proposal={p} resolve={resolve} /></ChakraProvider>);

describe("WhatItDoes — v8.3.0 messages", () => {
    it("says a rate limit add with the token's ticker", () => {
        renderIt(proposal({
            "@type": "/ratelimit.v1.MsgAddRateLimit", denom: "factory/bze1x/HONEY", channel_or_client_id: "channel-0",
            max_percent_send: "2", max_percent_recv: "2", duration_hours: "24",
        }));
        const box = screen.getByTestId("action");
        expect(box).toHaveTextContent("Add an IBC limit for HONEY on channel-0: 2% out / 2% in per 24 h.");
        expect(box).not.toHaveAttribute("data-emergency");
    });

    it("lists each pool of a fee change and falls back to the raw denom", () => {
        renderIt(proposal({
            "@type": "/bze.tradebin.MsgUpdatePools",
            updates: [{ pool_id: "factory/bze1x/HONEY_uusdc", fee: "0.003", fee_dest: { treasury: "0.3", burner: "0.2", providers: "0.5" } }],
        }));
        expect(screen.getByTestId("action")).toHaveTextContent("Change the fees of 1 pool.");
        expect(screen.getByTestId("action-detail")).toHaveTextContent("HONEY/uusdc: fee 0.3%, split LP Rewards 50% / Protocol 30% / Buyback & Burn 20%");
    });

    it("gives an emergency message its own label", () => {
        renderIt(proposal({ "@type": "/bze.guardian.v1.MsgHaltChain", reason: "bug" }));
        const box = screen.getByTestId("action");
        expect(box).toHaveAttribute("data-emergency", "true");
        expect(box).toHaveTextContent("Emergency action");
        expect(box).toHaveTextContent("Reason given: bug");
        // the title says it once; the sentence doesn't repeat it
        expect(box).toHaveTextContent("Stop the chain at the next block.");
        expect(box).not.toHaveTextContent("Emergency:");
    });

    it("links a real address and shows an untrusted one as plain text", () => {
        const adminOf = (new_admin: string) => proposal({ "@type": "/bze.tokenfactory.MsgSetDenomAdmin", denom: "factory/bze1x/HONEY", new_admin });
        const good = renderIt(adminOf("bze1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq"));
        expect(good.container.querySelector("a")).not.toBeNull();
        good.unmount();
        const bad = renderIt(adminOf("../x?y=1"));
        expect(bad.container.querySelector("a")).toBeNull();
        expect(screen.getByTestId("action")).toHaveTextContent("../x?y=1");
    });
});

describe("WhatItDoes — parameter changes", () => {
    it("names the module and the single parameter it sets", () => {
        renderIt(proposal({ "@type": "/bze.dao.v1.MsgUpdateParams", params: { voting_period: "86400s" } }));
        const box = screen.getByTestId("action");
        expect(box).toHaveTextContent("Sets the DAO module's parameter:");
        expect(box).not.toHaveTextContent("all 1");
    });

    it("counts every parameter a whole-module update sets", () => {
        renderIt(proposal({ "@type": "/bze.dao.v1.MsgUpdateParams", params: { a: "1", b: "2", c: "3", d: "4", e: "5" } }));
        expect(screen.getByTestId("action")).toHaveTextContent("Sets all 5 parameters of the DAO module:");
    });

    it("says how many parameters a legacy change touches, with the module's readable name", () => {
        renderIt(proposal({
            "@type": "/cosmos.gov.v1.MsgExecLegacyContent",
            content: {
                "@type": "/cosmos.params.v1beta1.ParameterChangeProposal",
                changes: [{ subspace: "tradebin", key: "MakerFee", value: "\"100\"" }, { subspace: "tradebin", key: "TakerFee", value: "\"200\"" }],
            },
        }));
        expect(screen.getByTestId("action")).toHaveTextContent("Changes 2 parameters of the DEX module:");
    });

    it("says a legacy change of one parameter in the singular", () => {
        renderIt(proposal({
            "@type": "/cosmos.gov.v1.MsgExecLegacyContent",
            content: { "@type": "/cosmos.params.v1beta1.ParameterChangeProposal", changes: [{ subspace: "staking", key: "MaxValidators", value: "\"100\"" }] },
        }));
        expect(screen.getByTestId("action")).toHaveTextContent("Changes a parameter of the staking module:");
    });

    it("names the IBC transfer module in full", () => {
        renderIt(proposal({ "@type": "/ibc.applications.transfer.v1.MsgUpdateParams", params: { send_enabled: true } }));
        expect(screen.getByTestId("action")).toHaveTextContent("Sets the IBC transfer module's parameter:");
    });

    it("falls back to an unknown module's own name", () => {
        renderIt(proposal({ "@type": "/acme.widgets.v1.MsgUpdateParams", params: { a: "1", b: "2" } }));
        expect(screen.getByTestId("action")).toHaveTextContent("Sets all 2 parameters of the widgets module:");
    });
});

describe("WhatItDoes — values", () => {
    it("shows a coin value as an amount with its ticker", () => {
        renderIt(proposal({ "@type": "/bze.dao.v1.MsgUpdateParams", params: { min_deposit: { denom: "ubze", amount: "50000000000" } } }));
        const box = screen.getByTestId("action");
        expect(box).toHaveTextContent("50,000 BZE");
        expect(box).not.toHaveTextContent("\"denom\"");
    });

    it("shows a list of coins in words, a known token by its ticker", () => {
        renderIt(proposal({
            "@type": "/bze.dao.v1.MsgUpdateParams",
            params: { fees: [{ denom: "ubze", amount: "1000000" }, { denom: "factory/bze1x/HONEY", amount: "2500000" }] },
        }));
        expect(screen.getByTestId("action")).toHaveTextContent("1 BZE and 2.5 HONEY");
    });

    it("reads a coin out of a legacy JSON-encoded value", () => {
        renderIt(proposal({
            "@type": "/cosmos.gov.v1.MsgExecLegacyContent",
            content: {
                "@type": "/cosmos.params.v1beta1.ParameterChangeProposal",
                changes: [{ subspace: "tradebin", key: "CreateMarketFee", value: "{\"denom\":\"ubze\",\"amount\":\"25000000000\"}" }],
            },
        }));
        expect(screen.getByTestId("action")).toHaveTextContent("25,000 BZE");
    });

    it("shows a value as a coin only when it is exactly a denom and a whole-number amount", () => {
        renderIt(proposal({
            "@type": "/bze.dao.v1.MsgUpdateParams",
            params: {
                ok: { denom: "ubze", amount: "50000000000" },
                extra: { denom: "ubze", amount: "1", memo: "x" },
                word: { denom: "ubze", amount: "abc" },
                empty: { denom: "ubze", amount: "" },
                decimal: { denom: "ubze", amount: "1.5" },
            },
        }));
        const box = screen.getByTestId("action");
        expect(box).toHaveTextContent("50,000 BZE");
        expect(box).toHaveTextContent("{\"denom\":\"ubze\",\"amount\":\"1\",\"memo\":\"x\"}");
        expect(box).toHaveTextContent("{\"denom\":\"ubze\",\"amount\":\"abc\"}");
        expect(box).toHaveTextContent("{\"denom\":\"ubze\",\"amount\":\"\"}");
        expect(box).toHaveTextContent("{\"denom\":\"ubze\",\"amount\":\"1.5\"}");
    });

    it("keeps showing any other object, an empty list and plain values as before", () => {
        renderIt(proposal({ "@type": "/bze.dao.v1.MsgUpdateParams", params: { split: { treasury: "0.3" }, none: [], mixed: [{ denom: "ubze", amount: "1" }, { x: 1 }], flag: true } }));
        const box = screen.getByTestId("action");
        expect(box).toHaveTextContent("{\"treasury\":\"0.3\"}");
        expect(box).toHaveTextContent("[]");
        expect(box).toHaveTextContent("[{\"denom\":\"ubze\",\"amount\":\"1\"},{\"x\":1}]");
        expect(box).toHaveTextContent("true");
    });
});
