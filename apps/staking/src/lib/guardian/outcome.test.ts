import {describe, expect, it} from "vitest";
import {encodeMsgValue} from "@bze/bze-ui-kit";
import {classifyFailure, feeShortfall, fixedFee, fixedGas, isOutcomeUnknown} from "./outcome";
import {buildGovProposal, UNDO_MSG} from "./undo";

describe("classifyFailure", () => {
    it("tells a chain refusal in the simulation apart from a node that could not be reached", () => {
        expect(classifyFailure({stage: "prepare", rawLog: "ABCI query failed (code 5): channel not found: transfer/channel-77"}, "x")).toBe("refused");
        expect(classifyFailure({stage: "prepare", rawLog: "failed to execute message; message index: 0: unauthorized"}, "x")).toBe("refused");
        expect(classifyFailure({stage: "prepare", rawLog: "Request failed: fetch failed"}, "x")).toBe("unreachable");
        expect(classifyFailure({stage: "prepare", rawLog: "Request timed out after 10000ms"}, "x")).toBe("unreachable");
        expect(classifyFailure({stage: "prepare", rawLog: "HTTP 502: Bad Gateway"}, "x")).toBe("unreachable");
        expect(classifyFailure({stage: "prepare", rawLog: "Gas simulation returned 0"}, "x")).toBe("unreachable");
    });

    it("treats a refusal before anything was built as blocked", () => {
        expect(classifyFailure({stage: "prepare"}, "Please connect the wallet")).toBe("blocked");
    });

    it("labels a failure without a hash by what happened", () => {
        expect(classifyFailure({stage: "sign", rawLog: "Request rejected"}, "x")).toBe("rejected");
        expect(classifyFailure({stage: "sign", rawLog: "Broadcast failed: tx already in mempool"}, "x")).toBe("not-sent");
        expect(classifyFailure(undefined, "x")).toBe("not-sent");
    });

    it("treats a hash without the chain's answer as an unknown outcome", () => {
        expect(classifyFailure({stage: "timeout", txHash: "H"}, "x")).toBe("unknown");
        expect(classifyFailure({stage: "chain", txHash: "H", rawLog: "fetch failed"}, "x")).toBe("unknown");
        expect(classifyFailure({stage: "chain", txHash: "H", code: 4, rawLog: "unauthorized"}, "x")).toBe("chain-refused");
        expect(isOutcomeUnknown("unknown")).toBe(true);
        expect(isOutcomeUnknown("chain-refused")).toBe(false);
    });
});

describe("a wallet that cannot pay the fee", () => {
    const LOG = "ABCI query failed (code 2): spendable balance 0ubze is smaller than 20000ubze: insufficient funds: insufficient funds "
        + "[x/txfeecollector/ante/deduct_fee.go:145] with gas used: '12639'";

    it("is told apart from a refused message and an unreachable node", () => {
        expect(classifyFailure({stage: "prepare", rawLog: LOG}, "x")).toBe("no-funds");
        // a fee amount the chain rejects says nothing about the wallet's balance
        expect(classifyFailure({stage: "prepare", rawLog: "ABCI query failed (code 13): insufficient fee"}, "x")).toBe("refused");
        expect(classifyFailure({stage: "sign", rawLog: "Broadcast failed: insufficient funds"}, "x")).toBe("no-funds");
        expect(classifyFailure({stage: "chain", txHash: "H", code: 5, rawLog: LOG}, "x")).toBe("no-funds");
        expect(classifyFailure({stage: "chain", txHash: "H", rawLog: LOG}, "x")).toBe("unknown");
    });

    it("does not blame the fee for a message that lacks funds, such as a proposal deposit", () => {
        const log = "ABCI query failed (code 5): failed to execute message; message index: 0: spendable balance 5ubze is smaller than 100ubze: insufficient funds";
        expect(classifyFailure({stage: "prepare", rawLog: log}, "x")).toBe("refused");
        expect(feeShortfall(log)).toBeNull();
    });

    it("reads what the wallet has and what was asked, in any fee token", () => {
        expect(feeShortfall(LOG)).toEqual({have: {amount: "0", denom: "ubze"}, need: {amount: "20000", denom: "ubze"}});
        expect(feeShortfall("spendable balance 3factory/bze1abc/utoken is smaller than 9factory/bze1abc/utoken: insufficient funds")?.need)
            .toEqual({amount: "9", denom: "factory/bze1abc/utoken"});
        expect(feeShortfall("spendable balance  is smaller than 1ibc/ABC: insufficient funds")).toEqual({need: {amount: "1", denom: "ibc/ABC"}});
        expect(feeShortfall("spendable balance 1ubze is smaller than 2ubze.")?.need).toEqual({amount: "2", denom: "ubze"});
        expect(feeShortfall("insufficient funds")).toEqual({});
        expect(feeShortfall("Request failed: fetch failed")).toBeNull();
    });
});

describe("fixedFee", () => {
    it("pays a generous fixed gas, more for each listed denom or type URL", () => {
        const close = {typeUrl: "/bze.guardian.v1.MsgCloseChannel", value: {signer: "s", channelId: "channel-0"}};
        const halt = {typeUrl: "/bze.guardian.v1.MsgHaltTradingDenoms", value: {signer: "s", denoms: ["a", "b"]}};
        const disable = {typeUrl: "/bze.guardian.v1.MsgDisableMessages", value: {signer: "s", msgTypeUrls: ["/a.M", "/b.M", "/c.M"]}};
        expect(fixedGas(close)).toBe(400_000);
        expect(fixedGas(halt)).toBe(460_000);
        expect(fixedGas(disable)).toBe(490_000);
        expect(fixedFee(close, 0.01, "ubze")).toEqual({amount: [{denom: "ubze", amount: "4000"}], gas: "400000"});
        expect(fixedFee(halt, 0.0125, "ubze").amount).toEqual([{denom: "ubze", amount: "5750"}]);
    });

    it("adds x/gov's storage charge for every byte of a proposal, so a long one still fits", () => {
        const unit = {denom: "ubze", decimals: 6, ticker: "BZE"};
        const inner = [{typeUrl: UNDO_MSG.unhaltDenoms, value: {authority: "bze1gov", denoms: Array.from({length: 200}, (_, i) => `factory/bze1creator/utoken${i}`)}}];
        const built = buildGovProposal("bze1someone", inner, {title: "Undo", summary: "x".repeat(10_000), metadata: "", deposit: "1", expedited: false}, unit, undefined);
        if (!built.ok) throw new Error(built.error);
        const bytes = encodeMsgValue(built.msg.typeUrl, built.msg.value).length;
        expect(bytes).toBeGreaterThan(15_000);
        // gov consumes 3 × WriteCostPerByte (30) per byte of the stored proposal, on top of the handler's own work
        expect(fixedGas(built.msg)).toBeGreaterThanOrEqual(400_000 + 30_000 + 90 * bytes);
    });
});
