import {describe, expect, it} from "vitest";
import {
    buildBlockDenom, buildCloseChannel, buildDisableMessages, buildHaltChain, buildHaltTradingDenoms, buildPauseAutomation,
    buildTightenRateLimit, disableableTypeUrls, isProtectedMsgTypeUrl, parsePercent, splitList, type Built,
} from "./messages";

const SIGNER = "bze1guardian";

const msgOf = (b: Built) => {
    if (!b.ok) throw new Error(`refused: ${b.error}`);
    return b.msg;
};
const warningsOf = (b: Built) => {
    if (!b.ok) throw new Error(`refused: ${b.error}`);
    return b.warnings;
};
const errorOf = (b: Built) => {
    if (b.ok) throw new Error("built, expected a refusal");
    return b.error;
};

describe("close a channel", () => {
    const state = {closedChannels: ["channel-9"]};

    it("builds MsgCloseChannel with the trimmed channel id", () => {
        expect(msgOf(buildCloseChannel(SIGNER, {channelId: " channel-3 "}, state))).toEqual({
            typeUrl: "/bze.guardian.v1.MsgCloseChannel",
            value: {signer: SIGNER, channelId: "channel-3"},
        });
        expect(msgOf(buildCloseChannel(SIGNER, {channelId: "channel-0"}, state)).value).toEqual({signer: SIGNER, channelId: "channel-0"});
    });

    it.each(["", "channel-", "channel-07", "channel-00", "connection-0", "channel 0", "channel-0/transfer", "channel-18446744073709551616"])(
        "refuses the non-canonical id %j", (channelId) => {
            expect(buildCloseChannel(SIGNER, {channelId}, state).ok).toBe(false);
        });

    // The page's state may be stale (governance just reopened it): a warning, never a refusal.
    it("only warns about a channel that looks closed already", () => {
        const b = buildCloseChannel(SIGNER, {channelId: "channel-9"}, state);
        expect(msgOf(b).value).toEqual({signer: SIGNER, channelId: "channel-9"});
        expect(warningsOf(b)).toEqual([expect.stringMatching(/channel-9 looks closed already/)]);
        expect(warningsOf(buildCloseChannel(SIGNER, {channelId: "channel-3"}, state))).toEqual([]);
    });

    it("refuses a missing signer", () => {
        expect(errorOf(buildCloseChannel("", {channelId: "channel-3"}, state))).toMatch(/Connect/);
    });
});

describe("block a denom", () => {
    const state = {blockedDenoms: ["ibc/BLOCKED"]};

    it("builds MsgBlockDenom", () => {
        expect(msgOf(buildBlockDenom(SIGNER, {denom: "ibc/6490A7EAB61059BFC1CDDEB05917DD70BDF3A611654162A1A47DB930D40D8AF4"}, state))).toEqual({
            typeUrl: "/bze.guardian.v1.MsgBlockDenom",
            value: {signer: SIGNER, denom: "ibc/6490A7EAB61059BFC1CDDEB05917DD70BDF3A611654162A1A47DB930D40D8AF4"},
        });
        expect(msgOf(buildBlockDenom(SIGNER, {denom: "factory/bze1abc/utoken"}, state)).value).toEqual({signer: SIGNER, denom: "factory/bze1abc/utoken"});
    });

    it.each(["", "u bze", "ab", "a".repeat(129), "1ubze"])("refuses the invalid denom %j", (denom) => {
        expect(buildBlockDenom(SIGNER, {denom}, state).ok).toBe(false);
    });

    it("only warns about a denom that looks blocked already", () => {
        const b = buildBlockDenom(SIGNER, {denom: "ibc/BLOCKED"}, state);
        expect(msgOf(b).value).toEqual({signer: SIGNER, denom: "ibc/BLOCKED"});
        expect(warningsOf(b)).toEqual([expect.stringMatching(/looks blocked already/)]);
    });
});

describe("tighten a rate limit", () => {
    const input = {denom: "ubze", channelId: "channel-0", maxPercentSend: "2", maxPercentRecv: "0"};
    const current = {maxPercentSend: "10", maxPercentRecv: "5"};

    it("builds MsgTightenRateLimit and always sends both quotas, 0 included", () => {
        expect(msgOf(buildTightenRateLimit(SIGNER, input, current))).toEqual({
            typeUrl: "/bze.guardian.v1.MsgTightenRateLimit",
            value: {signer: SIGNER, denom: "ubze", channelId: "channel-0", maxPercentSend: "2", maxPercentRecv: "0"},
        });
    });

    it("accepts quotas equal to the current ones and writes percents the way the chain reads them", () => {
        expect(msgOf(buildTightenRateLimit(SIGNER, {...input, maxPercentSend: "010", maxPercentRecv: "5"}, current)).value)
            .toMatchObject({maxPercentSend: "10", maxPercentRecv: "5"});
    });

    it("refuses a raise of either quota", () => {
        expect(errorOf(buildTightenRateLimit(SIGNER, {...input, maxPercentSend: "11"}, current))).toMatch(/Outgoing can only go down: it is 10%/);
        expect(errorOf(buildTightenRateLimit(SIGNER, {...input, maxPercentRecv: "6"}, current))).toMatch(/Incoming can only go down: it is 5%/);
    });

    it("checks only the 0–100 range when the current limit is unknown", () => {
        expect(buildTightenRateLimit(SIGNER, {...input, maxPercentSend: "100", maxPercentRecv: "100"}).ok).toBe(true);
        expect(buildTightenRateLimit(SIGNER, {...input, maxPercentSend: "101"}).ok).toBe(false);
    });

    it.each(["", "-1", "101", "1.5", "abc", "1000"])("refuses the percent %j", (percent) => {
        expect(buildTightenRateLimit(SIGNER, {...input, maxPercentSend: percent}).ok).toBe(false);
        expect(buildTightenRateLimit(SIGNER, {...input, maxPercentRecv: percent}).ok).toBe(false);
    });

    it("refuses an empty denom and an invalid channel identifier", () => {
        expect(buildTightenRateLimit(SIGNER, {...input, denom: " "}).ok).toBe(false);
        expect(buildTightenRateLimit(SIGNER, {...input, channelId: "chan-0"}).ok).toBe(false);
        expect(buildTightenRateLimit(SIGNER, {...input, channelId: ""}).ok).toBe(false);
        expect(buildTightenRateLimit(SIGNER, {...input, channelId: "channel-0/x"}).ok).toBe(false);
    });
});

describe("halt trading denoms", () => {
    const state = {nativeDenom: "ubze"};

    it("builds MsgHaltTradingDenoms with the denoms in order", () => {
        expect(msgOf(buildHaltTradingDenoms(SIGNER, {denoms: ["factory/bze1abc/utoken", " uother "]}, state))).toEqual({
            typeUrl: "/bze.guardian.v1.MsgHaltTradingDenoms",
            value: {signer: SIGNER, denoms: ["factory/bze1abc/utoken", "uother"]},
        });
    });

    it("refuses no denoms, the native denom, a duplicate, an invalid denom and more than 1000", () => {
        expect(errorOf(buildHaltTradingDenoms(SIGNER, {denoms: []}, state))).toMatch(/at least one/);
        expect(errorOf(buildHaltTradingDenoms(SIGNER, {denoms: ["utoken", "ubze"]}, state))).toMatch(/native denom ubze/);
        expect(errorOf(buildHaltTradingDenoms(SIGNER, {denoms: ["utoken", "utoken"]}, state))).toMatch(/twice/);
        expect(errorOf(buildHaltTradingDenoms(SIGNER, {denoms: ["u token"]}, state))).toMatch(/not a valid denom/);
        const many = Array.from({length: 1001}, (_, i) => `factory/bze1abc/u${i}`);
        expect(errorOf(buildHaltTradingDenoms(SIGNER, {denoms: many}, state))).toMatch(/At most 1000/);
        expect(buildHaltTradingDenoms(SIGNER, {denoms: many.slice(0, 1000)}, state).ok).toBe(true);
    });
});

describe("pause automation", () => {
    it("builds MsgPauseAutomation", () => {
        expect(msgOf(buildPauseAutomation(SIGNER, {automationPaused: false}))).toEqual({
            typeUrl: "/bze.guardian.v1.MsgPauseAutomation",
            value: {signer: SIGNER},
        });
    });

    it("only warns when the automation looks paused already", () => {
        const b = buildPauseAutomation(SIGNER, {automationPaused: true});
        expect(msgOf(b).value).toEqual({signer: SIGNER});
        expect(warningsOf(b)).toEqual([expect.stringMatching(/looks paused already/)]);
    });
});

describe("disable message types", () => {
    const state = {disabledMessages: ["/bze.burner.MsgFundBurner"]};

    it("builds MsgDisableMessages from picked and typed type URLs", () => {
        expect(msgOf(buildDisableMessages(SIGNER, {typeUrls: ["/bze.tradebin.MsgMultiSwap", " /cosmos.bank.v1beta1.MsgSend "]}, state))).toEqual({
            typeUrl: "/bze.guardian.v1.MsgDisableMessages",
            value: {signer: SIGNER, msgTypeUrls: ["/bze.tradebin.MsgMultiSwap", "/cosmos.bank.v1beta1.MsgSend"]},
        });
    });

    it.each([
        "/cosmos.gov.v1.MsgVote", "/cosmos.gov.v1beta1.MsgVote", "/cosmos.circuit.v1.MsgResetCircuitBreaker",
        "/cosmos.upgrade.v1beta1.MsgSoftwareUpgrade", "/bze.guardian.v1.MsgDisableMessages",
        "/bze.dao.MsgSubmitProposal", "/bze.dao.MsgVote", "/bze.dao.MsgSettleProposal",
    ])("refuses the protected %s", (url) => {
        expect(isProtectedMsgTypeUrl(url)).toBe(true);
        expect(errorOf(buildDisableMessages(SIGNER, {typeUrls: ["/bze.tradebin.MsgMultiSwap", url]}, state))).toMatch(/can never be disabled/);
    });

    it("does not protect look-alikes", () => {
        for (const url of ["/bze.dao.MsgCreateDao", "/cosmos.governance.MsgX", "/bze.guardianx.MsgX", "/cosmos.authz.v1beta1.MsgExec"]) {
            expect(isProtectedMsgTypeUrl(url)).toBe(false);
        }
    });

    it("only warns about types that look disabled already", () => {
        const b = buildDisableMessages(SIGNER, {typeUrls: ["/bze.burner.MsgFundBurner", "/bze.tradebin.MsgMultiSwap"]}, state);
        expect(msgOf(b).value).toEqual({signer: SIGNER, msgTypeUrls: ["/bze.burner.MsgFundBurner", "/bze.tradebin.MsgMultiSwap"]});
        expect(warningsOf(b)).toEqual([expect.stringMatching(/^\/bze\.burner\.MsgFundBurner looks disabled already/)]);
    });

    it("refuses none, a bad URL, a duplicate and more than 100", () => {
        expect(errorOf(buildDisableMessages(SIGNER, {typeUrls: []}, state))).toMatch(/at least one/);
        expect(errorOf(buildDisableMessages(SIGNER, {typeUrls: ["/"]}, state))).toMatch(/not a type URL/);
        expect(errorOf(buildDisableMessages(SIGNER, {typeUrls: ["bze.tradebin.MsgMultiSwap"]}, state))).toMatch(/not a type URL/);
        expect(errorOf(buildDisableMessages(SIGNER, {typeUrls: ["/a.MsgX", "/a.MsgX"]}, state))).toMatch(/twice/);
        const many = Array.from({length: 101}, (_, i) => `/bze.tradebin.Msg${i}`);
        expect(errorOf(buildDisableMessages(SIGNER, {typeUrls: many}, state))).toMatch(/At most 100/);
        expect(buildDisableMessages(SIGNER, {typeUrls: many.slice(0, 100)}, state).ok).toBe(true);
    });

    it("offers only known types that are not protected, sorted and once each", () => {
        expect(disableableTypeUrls(
            ["/cosmos.gov.v1.MsgVote", "/bze.tradebin.MsgMultiSwap", "/bze.burner.MsgFundBurner", "/bze.dao.MsgVote", "/bze.dao.MsgCreateDao", "/bze.tradebin.MsgMultiSwap"],
        )).toEqual(["/bze.burner.MsgFundBurner", "/bze.dao.MsgCreateDao", "/bze.tradebin.MsgMultiSwap"]);
    });

    it("leaves the governance-only undo messages out of the picker", () => {
        expect(disableableTypeUrls(
            ["/bze.tradebin.MsgUnhaltDenoms", "/ratelimit.v1.MsgUpdateRateLimit", "/cosmos.circuit.v1.MsgResetCircuitBreaker", "/bze.tradebin.MsgMultiSwap"],
        )).toEqual(["/bze.tradebin.MsgMultiSwap"]);
    });
});

describe("halt the chain", () => {
    const state = {chainId: "beezee-1"};

    it("builds MsgHaltChain once the chain id is typed exactly", () => {
        expect(msgOf(buildHaltChain(SIGNER, {reason: " incident in progress ", confirmation: "beezee-1"}, state))).toEqual({
            typeUrl: "/bze.guardian.v1.MsgHaltChain",
            value: {signer: SIGNER, reason: "incident in progress"},
        });
    });

    it("refuses a wrong or missing confirmation", () => {
        expect(errorOf(buildHaltChain(SIGNER, {reason: "x", confirmation: ""}, state))).toMatch(/beezee-1/);
        expect(errorOf(buildHaltChain(SIGNER, {reason: "x", confirmation: "BEEZEE-1"}, state))).toMatch(/beezee-1/);
        expect(errorOf(buildHaltChain(SIGNER, {reason: "x", confirmation: "beezee-1 "}, state))).toMatch(/beezee-1/);
    });

    it("refuses an empty reason and one over 256 bytes, counting bytes not characters", () => {
        expect(errorOf(buildHaltChain(SIGNER, {reason: "  ", confirmation: "beezee-1"}, state))).toMatch(/reason/);
        expect(buildHaltChain(SIGNER, {reason: "a".repeat(256), confirmation: "beezee-1"}, state).ok).toBe(true);
        expect(errorOf(buildHaltChain(SIGNER, {reason: "a".repeat(257), confirmation: "beezee-1"}, state))).toMatch(/257 bytes/);
        // 128 two-byte characters fit, 129 do not
        expect(buildHaltChain(SIGNER, {reason: "é".repeat(128), confirmation: "beezee-1"}, state).ok).toBe(true);
        expect(errorOf(buildHaltChain(SIGNER, {reason: "é".repeat(129), confirmation: "beezee-1"}, state))).toMatch(/258 bytes/);
    });
});

describe("input helpers", () => {
    it("parses whole percents from 0 to 100", () => {
        expect(parsePercent("0")).toBe("0");
        expect(parsePercent(" 07 ")).toBe("7");
        expect(parsePercent("100")).toBe("100");
        expect(parsePercent("101")).toBeUndefined();
        expect(parsePercent("")).toBeUndefined();
    });

    it("splits typed lists on commas, spaces and new lines", () => {
        expect(splitList("a, b\nc  d,,")).toEqual(["a", "b", "c", "d"]);
    });
});
