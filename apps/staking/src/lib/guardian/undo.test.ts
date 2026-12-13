import {describe, expect, it} from "vitest";
import {encodeMsgValue, msgValueToJson, type GovParams} from "@bze/bze-ui-kit";
import type {EncodeObject} from "@bze/bzejs/types";
import {MsgUpdateRateLimit} from "@bze/bzejs/ratelimit/v1/tx";
import type {GuardianState, RateLimitQuota} from "@/query/guardian";
import {
    buildGovProposal, buildUndoMessages, defaultSummary, depositRules, EMPTY_SELECTION, fullDeposit, keepInEffect, requiredInitialDeposit,
    submittedProposal, toMicro, UNDO_MSG, type BuiltMsgs, type DepositRules, type UndoSelection,
} from "./undo";

const GOV = "bze1govmodule";
const STATE: GuardianState = {
    blockedDenoms: ["ibc/USDC"], closedChannels: ["channel-9"], automationPaused: true,
    disabledMessages: ["/bze.tradebin.MsgMultiSwap"], haltedDenoms: ["uatone"],
};
const LIMITS: RateLimitQuota[] = [{denom: "ubze", channelId: "channel-0", maxPercentSend: "10", maxPercentRecv: "5", durationHours: "24"}];
const sel = (s: Partial<UndoSelection>): UndoSelection => ({...EMPTY_SELECTION, ...s});

const msgsOf = (b: BuiltMsgs) => {
    if (!b.ok) throw new Error(`refused: ${b.error}`);
    return b.msgs;
};
const warningsOf = (b: BuiltMsgs) => {
    if (!b.ok) throw new Error(`refused: ${b.error}`);
    return b.warnings;
};
const errorOf = (b: {ok: boolean; error?: string}) => (b.ok ? "built" : b.error);

describe("buildUndoMessages: one message per undo, signed by the gov module account", () => {
    it("re-enables message types with x/circuit's reset", () => {
        expect(msgsOf(buildUndoMessages(GOV, sel({enableMessages: ["/bze.tradebin.MsgMultiSwap"]}), STATE, LIMITS))).toEqual([
            {typeUrl: UNDO_MSG.resetCircuitBreaker, value: {authority: GOV, msgTypeUrls: ["/bze.tradebin.MsgMultiSwap"]}},
        ]);
    });

    it("unblocks each token in its own message", () => {
        expect(msgsOf(buildUndoMessages(GOV, sel({unblockDenoms: ["ibc/USDC"]}), STATE, LIMITS))).toEqual([
            {typeUrl: UNDO_MSG.unblockDenom, value: {authority: GOV, denom: "ibc/USDC"}},
        ]);
    });

    it("reopens each channel in its own message", () => {
        expect(msgsOf(buildUndoMessages(GOV, sel({reopenChannels: ["channel-9"]}), STATE, LIMITS))).toEqual([
            {typeUrl: UNDO_MSG.reopenChannel, value: {authority: GOV, channelId: "channel-9"}},
        ]);
    });

    it("resumes the automation", () => {
        expect(msgsOf(buildUndoMessages(GOV, sel({resumeAutomation: true}), STATE, LIMITS))).toEqual([
            {typeUrl: UNDO_MSG.resumeAutomation, value: {authority: GOV}},
        ]);
    });

    it("lifts the DEX halt with tradebin's unhalt", () => {
        expect(msgsOf(buildUndoMessages(GOV, sel({unhaltDenoms: ["uatone"]}), STATE, LIMITS))).toEqual([
            {typeUrl: UNDO_MSG.unhaltDenoms, value: {authority: GOV, denoms: ["uatone"]}},
        ]);
    });

    it("sets a rate limit's quotas and keeps its denom, channel and window as on chain", () => {
        const msgs = msgsOf(buildUndoMessages(GOV, sel({rateLimits: [{denom: "ubze", channelId: "channel-0", send: " 50 ", recv: "0"}]}), STATE, LIMITS));
        expect(msgs).toEqual([{
            typeUrl: UNDO_MSG.updateRateLimit,
            value: {authority: GOV, denom: "ubze", channelOrClientId: "channel-0", maxPercentSend: "50", maxPercentRecv: "0", durationHours: BigInt(24)},
        }]);
        // the 0 % quota reaches the chain as "0", never as an unset Int
        const decoded = MsgUpdateRateLimit.decode(encodeMsgValue(msgs[0].typeUrl, msgs[0].value));
        expect(decoded.maxPercentRecv).toBe("0");
        expect(decoded.durationHours).toBe(BigInt(24));
    });

    it("warns on the review that a rate-limit update resets the counted flow", () => {
        expect(warningsOf(buildUndoMessages(GOV, sel({rateLimits: [{denom: "ubze", channelId: "channel-0", send: "50", recv: "5"}]}), STATE, LIMITS)))
            .toEqual(["Setting a rate limit again also resets its counted inflow and outflow to zero."]);
    });

    it("refuses rate-limit quotas the chain refuses, or that change nothing", () => {
        const update = (send: string, recv: string) => buildUndoMessages(GOV, sel({rateLimits: [{denom: "ubze", channelId: "channel-0", send, recv}]}), STATE, LIMITS);
        expect(errorOf(update("0", "0"))).toBe("At least one quota for ubze on channel-0 must be above 0 %.");
        expect(errorOf(update("101", "5"))).toBe("The quotas for ubze on channel-0 must be whole percents from 0 to 100.");
        expect(errorOf(update("1.5", "5"))).toBe("The quotas for ubze on channel-0 must be whole percents from 0 to 100.");
        expect(errorOf(update("10", "5"))).toBe("The quotas for ubze on channel-0 are what they are now: change one or untick it.");
        expect(errorOf(buildUndoMessages(GOV, sel({rateLimits: [{denom: "ubze", channelId: "channel-0", send: "50", recv: "5"}]}), STATE, [{...LIMITS[0], durationHours: ""}])))
            .toBe("The window of the rate limit for ubze on channel-0 could not be read.");
        expect(errorOf(buildUndoMessages(GOV, sel({rateLimits: [{denom: "uatone", channelId: "channel-0", send: "50", recv: "5"}]}), STATE, LIMITS)))
            .toBe("The rate limit for uatone on channel-0 is no longer listed. Read the state again.");
    });

    it("puts the re-enable first, so the messages after it are not refused by the circuit breaker", () => {
        const msgs = msgsOf(buildUndoMessages(GOV, {
            enableMessages: ["/bze.tradebin.MsgMultiSwap"], unblockDenoms: ["ibc/USDC"], reopenChannels: ["channel-9"], resumeAutomation: true,
            unhaltDenoms: ["uatone"], rateLimits: [{denom: "ubze", channelId: "channel-0", send: "50", recv: "5"}],
        }, STATE, LIMITS));
        expect(msgs.map((m) => m.typeUrl)).toEqual([
            UNDO_MSG.resetCircuitBreaker, UNDO_MSG.unblockDenom, UNDO_MSG.reopenChannel, UNDO_MSG.resumeAutomation, UNDO_MSG.unhaltDenoms, UNDO_MSG.updateRateLimit,
        ]);
    });

    it("refuses without a signer or without anything ticked", () => {
        expect(errorOf(buildUndoMessages("", sel({resumeAutomation: true}), STATE, LIMITS))).toMatch(/governance module address could not be read/);
        expect(errorOf(buildUndoMessages(GOV, EMPTY_SELECTION, STATE, LIMITS))).toBe("Tick at least one thing to undo.");
        expect(errorOf(buildUndoMessages(GOV, sel({unhaltDenoms: ["uatone", "uatone"]}), STATE, LIMITS))).toBe("uatone is listed twice.");
        expect(errorOf(buildUndoMessages(GOV, sel({unblockDenoms: ["x"]}), STATE, LIMITS))).toBe("x is not a valid denom.");
    });

    it("warns, without refusing, about what the state no longer shows: such a message fails the whole proposal when it runs", () => {
        const nothing: GuardianState = {blockedDenoms: [], closedChannels: [], automationPaused: false, disabledMessages: [], haltedDenoms: []};
        const warnings = warningsOf(buildUndoMessages(GOV, sel({reopenChannels: ["channel-9"], resumeAutomation: true, enableMessages: ["/a.M"]}), nothing, LIMITS));
        expect(warnings).toEqual([
            "/a.M no longer looks disabled. If that is so when the proposal passes, the whole proposal fails and nothing in it applies.",
            "channel-9 no longer looks closed. If that is so when the proposal passes, the whole proposal fails and nothing in it applies.",
            "Fee conversion and burning no longer look paused. If that is so when the proposal passes, the whole proposal fails and nothing in it applies.",
        ]);
    });

    it("warns when an undo message's own type stays disabled", () => {
        const state = {...STATE, disabledMessages: [UNDO_MSG.unhaltDenoms]};
        expect(warningsOf(buildUndoMessages(GOV, sel({unhaltDenoms: ["uatone"]}), state, LIMITS))).toEqual([
            `${UNDO_MSG.unhaltDenoms} is disabled: tick it under message types too, or the proposal fails when it runs.`,
        ]);
        expect(warningsOf(buildUndoMessages(GOV, sel({unhaltDenoms: ["uatone"], enableMessages: [UNDO_MSG.unhaltDenoms]}), state, LIMITS))).toEqual([]);
    });
});

describe("keepInEffect", () => {
    it("drops what the state no longer lists after a reload", () => {
        const picked = sel({
            enableMessages: ["/bze.tradebin.MsgMultiSwap", "/gone.M"], unblockDenoms: ["ibc/USDC", "ugone"], reopenChannels: ["channel-1"],
            resumeAutomation: true, unhaltDenoms: ["uatone"], rateLimits: [{denom: "ubze", channelId: "channel-0", send: "5", recv: "5"}, {denom: "u", channelId: "channel-7", send: "1", recv: "1"}],
        });
        expect(keepInEffect(picked, {...STATE, automationPaused: false}, LIMITS)).toEqual({
            enableMessages: ["/bze.tradebin.MsgMultiSwap"], unblockDenoms: ["ibc/USDC"], reopenChannels: [], resumeAutomation: false,
            unhaltDenoms: ["uatone"], rateLimits: [{denom: "ubze", channelId: "channel-0", send: "5", recv: "5"}],
        });
    });
});

const PARAMS = {
    min_deposit: [{denom: "ubze", amount: "1000000000"}],
    expedited_min_deposit: [{denom: "ubze", amount: "5000000000"}],
    min_initial_deposit_ratio: "0.250000000000000000",
    expedited_voting_period: "86400s",
} as unknown as GovParams;

describe("deposit rules", () => {
    it("reads the deposits and whether expedited proposals are allowed", () => {
        const rules = depositRules(PARAMS, "ubze");
        expect(rules).toEqual({
            denom: "ubze", minDeposit: "1000000000", expeditedMinDeposit: "5000000000", minInitialRatio: "0.250000000000000000", minDepositRatio: "0", expeditedAllowed: true,
        });
        expect(fullDeposit(rules, true)).toBe("5000000000");
        expect(requiredInitialDeposit(rules, false)).toBe("250000000");
        expect(requiredInitialDeposit(rules, true)).toBe("1250000000");
        expect(depositRules({...PARAMS, expedited_voting_period: null}, "ubze").expeditedAllowed).toBe(false);
        expect(depositRules({...PARAMS, expedited_min_deposit: []}, "ubze").expeditedAllowed).toBe(false);
    });

    it("rounds the initial deposit half to even, as LegacyDec.RoundInt does", () => {
        const rules: DepositRules = {denom: "ubze", minDeposit: "5", expeditedMinDeposit: "0", minInitialRatio: "0.5", minDepositRatio: "0", expeditedAllowed: false};
        expect(requiredInitialDeposit(rules, false)).toBe("2");
        expect(requiredInitialDeposit({...rules, minDeposit: "7"}, false)).toBe("4");
    });

    it("asks for min_deposit_ratio of the min deposit when that is more than the initial ratio, truncated as AddDeposit does", () => {
        const rules = depositRules({...PARAMS, min_initial_deposit_ratio: "0.010000000000000000", min_deposit_ratio: "0.250000000000000000"} as GovParams, "ubze");
        expect(rules.minDepositRatio).toBe("0.250000000000000000");
        expect(requiredInitialDeposit(rules, false)).toBe("250000000");
        expect(requiredInitialDeposit(rules, true)).toBe("1250000000");
        // truncated, not rounded: 7 × 0.5 = 3.5 → 3; the initial ratio's 0.4 → 2.8 rounds to 3 as well
        const small: DepositRules = {denom: "ubze", minDeposit: "7", expeditedMinDeposit: "0", minInitialRatio: "0", minDepositRatio: "0.5", expeditedAllowed: false};
        expect(requiredInitialDeposit(small, false)).toBe("3");
    });

    it("turns a display amount into micro-units and refuses more decimals than the token has", () => {
        expect(toMicro("1000", 6)).toBe("1000000000");
        expect(toMicro(" 0.000001 ", 6)).toBe("1");
        expect(toMicro("0.0000001", 6)).toBeUndefined();
        expect(toMicro("-1", 6)).toBeUndefined();
        expect(toMicro("1e3", 6)).toBeUndefined();
    });
});

describe("buildGovProposal", () => {
    const UNIT = {denom: "ubze", decimals: 6, ticker: "BZE"};
    const RULES = depositRules(PARAMS, "ubze");
    const INNER: EncodeObject[] = [
        {typeUrl: UNDO_MSG.resetCircuitBreaker, value: {authority: GOV, msgTypeUrls: ["/bze.tradebin.MsgMultiSwap"]}},
        {typeUrl: UNDO_MSG.updateRateLimit, value: {authority: GOV, denom: "ubze", channelOrClientId: "channel-0", maxPercentSend: "0", maxPercentRecv: "20", durationHours: BigInt(24)}},
    ];
    const INPUT = {title: " Undo ", summary: "Undo it", metadata: "", deposit: "1000", expedited: false};

    it("packs every undo message in one proposal, with the deposit in micro-units", () => {
        const b = buildGovProposal("bze1someone", INNER, INPUT, UNIT, RULES);
        if (!b.ok) throw new Error(b.error);
        expect(b.warnings).toEqual([]);
        expect(b.msg.typeUrl).toBe("/cosmos.gov.v1.MsgSubmitProposal");
        expect(msgValueToJson(b.msg.typeUrl, b.msg.value)).toEqual({
            messages: [
                {"@type": UNDO_MSG.resetCircuitBreaker, authority: GOV, msg_type_urls: ["/bze.tradebin.MsgMultiSwap"]},
                {"@type": UNDO_MSG.updateRateLimit, authority: GOV, denom: "ubze", channel_or_client_id: "channel-0", max_percent_send: "0", max_percent_recv: "20", duration_hours: "24"},
            ],
            initial_deposit: [{denom: "ubze", amount: "1000000000"}],
            proposer: "bze1someone",
            title: "Undo",
            summary: "Undo it",
        });
    });

    it("sends no coin at all for no deposit when the chain takes that", () => {
        const free = {...RULES, minInitialRatio: "0"};
        const b = buildGovProposal("bze1someone", INNER, {...INPUT, deposit: ""}, UNIT, free);
        if (!b.ok) throw new Error(b.error);
        expect((b.msg.value as {initialDeposit: unknown[]}).initialDeposit).toEqual([]);
        expect(b.warnings).toEqual(["The vote starts only once the deposits reach 1000 BZE; until then the proposal waits in its deposit period."]);
    });

    it("refuses a deposit under the initial minimum, and warns under the full one", () => {
        expect(errorOf(buildGovProposal("bze1someone", INNER, {...INPUT, deposit: "249.999999"}, UNIT, RULES)))
            .toBe("The chain needs a deposit of at least 250 BZE to take the proposal.");
        const b = buildGovProposal("bze1someone", INNER, {...INPUT, deposit: "250"}, UNIT, RULES);
        expect(b.ok && b.warnings).toEqual(["The vote starts only once the deposits reach 1000 BZE; until then the proposal waits in its deposit period."]);
        // expedited asks for its own, higher deposit
        expect(errorOf(buildGovProposal("bze1someone", INNER, {...INPUT, deposit: "1000", expedited: true}, UNIT, RULES)))
            .toBe("The chain needs a deposit of at least 1250 BZE to take the proposal.");
        expect(errorOf(buildGovProposal("bze1someone", INNER, {...INPUT, deposit: "abc"}, UNIT, RULES))).toBe("The deposit must be an amount of BZE with at most 6 decimals.");
    });

    it("refuses to build the deposit when the gov params ask for more than one coin", () => {
        const two = depositRules({...PARAMS, min_deposit: [{denom: "ubze", amount: "1000000000"}, {denom: "uother", amount: "5"}]} as GovParams, "ubze");
        expect(errorOf(buildGovProposal("bze1someone", INNER, INPUT, UNIT, two))).toMatch(/more than one coin/);
        const twoExpedited = depositRules({...PARAMS, expedited_min_deposit: [{denom: "ubze", amount: "5000000000"}, {denom: "uother", amount: "5"}]} as GovParams, "ubze");
        expect(errorOf(buildGovProposal("bze1someone", INNER, INPUT, UNIT, twoExpedited))).toMatch(/more than one coin/);
    });

    it("refuses a deposit under min_deposit_ratio of the min deposit", () => {
        const rules = depositRules({...PARAMS, min_initial_deposit_ratio: "0.01", min_deposit_ratio: "0.25"} as GovParams, "ubze");
        expect(errorOf(buildGovProposal("bze1someone", INNER, {...INPUT, deposit: "100"}, UNIT, rules)))
            .toBe("The chain needs a deposit of at least 250 BZE to take the proposal.");
    });

    it("builds an expedited proposal only when the params allow it", () => {
        const b = buildGovProposal("bze1someone", INNER, {...INPUT, deposit: "5000", expedited: true}, UNIT, RULES);
        expect(b.ok && (b.msg.value as {expedited: boolean}).expedited).toBe(true);
        expect(errorOf(buildGovProposal("bze1someone", INNER, {...INPUT, expedited: true}, UNIT, {...RULES, expeditedAllowed: false})))
            .toBe("The gov params do not allow expedited proposals.");
    });

    it("leaves the deposit to the chain when the params could not be read", () => {
        const b = buildGovProposal("bze1someone", INNER, {...INPUT, deposit: "1"}, UNIT, undefined);
        expect(b.ok && b.warnings).toEqual(["The gov params could not be read: the chain checks the deposit."]);
        expect(b.ok && (b.msg.value as {initialDeposit: unknown[]}).initialDeposit).toEqual([{denom: "ubze", amount: "1000000"}]);
    });

    it("checks the texts as x/gov does", () => {
        expect(errorOf(buildGovProposal("", INNER, INPUT, UNIT, RULES))).toBe("Connect your wallet first.");
        expect(errorOf(buildGovProposal("bze1someone", [], INPUT, UNIT, RULES))).toBe("Tick at least one thing to undo.");
        expect(errorOf(buildGovProposal("bze1someone", INNER, {...INPUT, title: "  "}, UNIT, RULES))).toBe("Write a title.");
        expect(errorOf(buildGovProposal("bze1someone", INNER, {...INPUT, summary: ""}, UNIT, RULES))).toBe("Write a summary.");
        expect(errorOf(buildGovProposal("bze1someone", INNER, {...INPUT, title: "é".repeat(128)}, UNIT, RULES))).toBe("The title is too long: at most 255 bytes.");
        expect(errorOf(buildGovProposal("bze1someone", INNER, {...INPUT, metadata: "x".repeat(256)}, UNIT, RULES))).toBe("The metadata is too long: at most 255 bytes.");
        expect(errorOf(buildGovProposal("bze1someone", INNER, {...INPUT, metadata: JSON.stringify({title: "Other"})}, UNIT, RULES)))
            .toBe("The metadata's title must be the proposal's title.");
        expect(buildGovProposal("bze1someone", INNER, {...INPUT, metadata: JSON.stringify({title: "Undo", summary: "Undo it"})}, UNIT, RULES).ok).toBe(true);
        expect(buildGovProposal("bze1someone", INNER, {...INPUT, metadata: "ipfs://cid"}, UNIT, RULES).ok).toBe(true);
    });
});

describe("defaultSummary", () => {
    it("notes that a rate-limit update resets the counted flow", () => {
        expect(defaultSummary(sel({rateLimits: [{denom: "ubze", channelId: "channel-0", send: "50", recv: "5"}]}))).toBe(
            "Undo the guardian's emergency actions:\n\n- Set the rate limit of ubze on channel-0 to 50% out / 5% in\n\n"
            + "Setting a rate limit again also resets its counted inflow and outflow to zero.",
        );
    });

    it("lists the selection", () => {
        expect(defaultSummary(sel({reopenChannels: ["channel-9"], resumeAutomation: true}))).toBe(
            "Undo the guardian's emergency actions:\n\n- Reopen transfers on channel-9\n- Resume fee conversion and burning",
        );
        expect(defaultSummary(EMPTY_SELECTION)).toBe("");
    });
});

describe("submittedProposal", () => {
    it("reads the new proposal's id, and whether the deposit started the vote", () => {
        const withVote = {events: [
            {type: "message", attributes: [{key: "action", value: "/cosmos.gov.v1.MsgSubmitProposal"}]},
            {type: "submit_proposal", attributes: [{key: "proposal_id", value: "42"}]},
            {type: "submit_proposal", attributes: [{key: "voting_period_start", value: "42"}]},
        ]};
        expect(submittedProposal(withVote)).toEqual({id: "42", voting: true});
        expect(submittedProposal({events: [withVote.events[1]]})).toEqual({id: "42", voting: false});
    });

    it("reads base64 attributes too, and gives null when there is no such event", () => {
        const encoded = {events: [{type: "submit_proposal", attributes: [{key: btoa("proposal_id"), value: btoa("7")}]}]};
        expect(submittedProposal(encoded)).toEqual({id: "7", voting: false});
        expect(submittedProposal({events: []})).toBeNull();
        expect(submittedProposal(undefined)).toBeNull();
    });
});
