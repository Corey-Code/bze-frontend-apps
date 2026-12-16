import {describe, expect, it} from "vitest";
import "@bze/bzejs";
import {buildHaltChain, buildTightenRateLimit, type Built} from "./messages";
import {reviewMsg} from "./review";
import {buildGovProposal, UNDO_MSG} from "./undo";

const msgOf = (b: Built) => {
    if (!b.ok) throw new Error(`refused: ${b.error}`);
    return b.msg;
};

describe("reviewMsg", () => {
    it("shows the exact fields the chain reads, 0 % quotas included, and the governance wording", () => {
        const msg = msgOf(buildTightenRateLimit("bze1guardian", {denom: "ibc/ABC", channelId: "channel-3", maxPercentSend: "0", maxPercentRecv: "0"}));
        const review = reviewMsg(msg, (d) => (d === "ibc/ABC" ? {ticker: "USDC", decimals: 6} : undefined));
        expect(review.json).toEqual({signer: "bze1guardian", denom: "ibc/ABC", channel_id: "channel-3", max_percent_send: "0", max_percent_recv: "0"});
        expect(review.sentence).toBe("Emergency: lower the IBC limit of USDC on channel-3 to 0% out / 0% in");
    });

    it("carries the halt reason in the details", () => {
        const msg = msgOf(buildHaltChain("bze1guardian", {reason: "exploit", confirmation: "beezee-1"}, {chainId: "beezee-1"}));
        const review = reviewMsg(msg);
        expect(review.typeUrl).toBe("/bze.guardian.v1.MsgHaltChain");
        expect(review.sentence).toBe("Emergency: stop the chain at the next block");
        expect(review.details).toEqual(["Reason given: exploit"]);
    });

    it("describes a proposal by its title, each message it runs and the deposit", () => {
        const inner = [
            {typeUrl: UNDO_MSG.reopenChannel, value: {authority: "bze1gov", channelId: "channel-9"}},
            {typeUrl: UNDO_MSG.resumeAutomation, value: {authority: "bze1gov"}},
        ];
        const msg = msgOf(buildGovProposal("bze1someone", inner, {title: "Undo", summary: "s", metadata: "", deposit: "1000", expedited: true}, {denom: "ubze", decimals: 6, ticker: "BZE"}, undefined));
        const review = reviewMsg(msg);
        expect(review.typeUrl).toBe("/cosmos.gov.v1.MsgSubmitProposal");
        expect(review.sentence).toBe("Submit a governance proposal: Undo");
        expect(review.details.slice(0, 2)).toEqual(["1. Reopen transfers on channel-9", "2. Resume fee conversion and burning"]);
        expect(review.details[2]).toMatch(/^Deposit: 1,?000 BZE$/);
        expect(review.details[3]).toBe("Expedited: a shorter vote with a higher threshold.");
        expect((review.json.messages as {"@type": string}[]).map((m) => m["@type"])).toEqual([UNDO_MSG.reopenChannel, UNDO_MSG.resumeAutomation]);
    });
});
