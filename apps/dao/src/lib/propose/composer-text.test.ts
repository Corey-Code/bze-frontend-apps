import {describe, expect, it} from "vitest";
import {DAO, DAO_ADDRESS, OTHER, STAKE_DAO, WALLET} from "@/test/composer-fixtures";
import type {MsgAction} from "@/lib/proposal-describe";
import {shortAddress} from "@/lib/format";
import {bytesLine, cardDetail, pickerSubtitle, sizeLine, slotsLine, tokenTitle, type CardTextContext, type Segment, type TokenAction} from "./composer-text";

const ctx: CardTextContext = {
    formatCoin: (c) => `${c.amount} ${c.denom}`,
    wallet: WALLET,
    nameOf: (a) => (a === DAO_ADDRESS ? "Founders" : undefined),
    daoName: (id) => (id === "9" ? "Pollen Fund" : `DAO ${id}`),
};
const plain = (segments: Segment[]) => segments.map((s) => (s.strong ? `*${s.text}*` : s.text)).join("");

describe("bytesLine", () => {
    it("counts characters up to the limit (the UTF-8 length, the chain's limit)", () => {
        expect(bytesLine(0, 140)).toEqual({text: "0 / 140 characters", over: false});
        expect(bytesLine(34, 140)).toEqual({text: "34 / 140 characters", over: false});
        expect(bytesLine(140, 140).over).toBe(false);
        expect(bytesLine(1200, 5000).text).toBe("1,200 / 5,000 characters");
    });

    it("says it is too long over the limit, without the bytes sentence", () => {
        expect(bytesLine(152, 140)).toEqual({text: "Too long: 152 / 140 characters", over: true});
        expect(bytesLine(152, 140).text).not.toMatch(/bytes|Emoji/);
    });
});

describe("sizeLine", () => {
    it("says nothing below 80 % of the byte limit", () => {
        expect(sizeLine(0, 20000, 0, 16)).toEqual({level: "ok", text: null});
        expect(sizeLine(3620, 20000, 2, 16)).toEqual({level: "ok", text: null});
        expect(sizeLine(15999, 20000, 16, 16)).toEqual({level: "ok", text: null});
    });
    it("warns from 80 % up to the limit itself", () => {
        expect(sizeLine(16000, 20000, 2, 16)).toEqual({level: "near", text: "Actions are near the size limit (16,000 of 20,000 bytes)."});
        expect(sizeLine(16400, 20000, 2, 16)).toEqual({level: "near", text: "Actions are near the size limit (16,400 of 20,000 bytes)."});
        expect(sizeLine(20000, 20000, 2, 16).level).toBe("near");
    });
    it("over the bytes: what to do", () => {
        expect(sizeLine(21400, 20000, 3, 16)).toEqual({level: "over", text: "21,400 of 20,000 bytes: remove an action or make one smaller"});
    });
    it("over the action count", () => {
        expect(sizeLine(10, 20000, 17, 16)).toEqual({level: "over", text: "17 of 16 actions: remove an action"});
    });
});

it("slotsLine counts the proposals in voting against the DAO's limit", () => {
    expect(slotsLine(2, 10)).toBe("2 of 10 proposal slots are in use.");
    expect(slotsLine(1, 10)).toBe("1 of 10 proposal slots is in use.");
    expect(slotsLine(0, 10)).toBe("0 of 10 proposal slots are in use.");
});

describe("pickerSubtitle", () => {
    it("names the DAO, its type and who governs it", () => {
        expect(pickerSubtitle({...DAO, admin: DAO.address})).toBe(`${DAO.name} · Member list · governs itself`);
        expect(pickerSubtitle({...STAKE_DAO, admin: OTHER})).toBe(`${STAKE_DAO.name} · Stakers · has an admin`);
    });
});

describe("cardDetail", () => {
    it("a payment: the amount in bold, then who gets it", () => {
        const send: MsgAction = {type: "send", from: DAO_ADDRESS, to: OTHER, amount: [{denom: "ubze", amount: "5"}], fromDao: true, subDao: null};
        expect(plain(cardDetail(send, ctx))).toBe(`*5 ubze* to *${shortAddress(OTHER)}*`);
    });
    it("a members change that adds the wallet says (you)", () => {
        expect(plain(cardDetail({type: "update_members", add: [WALLET], remove: []}, ctx))).toBe(`Add *${shortAddress(WALLET)}* (you)`);
        expect(plain(cardDetail({type: "update_members", add: [WALLET, OTHER], remove: [DAO_ADDRESS]}, ctx))).toBe("Add *2 addresses*, remove *Founders*");
    });
    it("names DAOs, never numbers them", () => {
        expect(plain(cardDetail({type: "accept_admin", daoId: "9", nominee: DAO_ADDRESS}, ctx))).toBe("Founders's proposals will act for Pollen Fund, its treasury included.");
        expect(plain(cardDetail({type: "admin_execute", daoId: "9", actions: [{type: "withdraw_nomination", daoId: "9"}]}, ctx))).toBe("*1 action* as Pollen Fund");
    });
    it("a rules change lists what changes", () => {
        const action: MsgAction = {type: "update_config", unchanged: false, changes: [{field: "threshold", label: "Threshold", before: "50%", after: "60%"}]};
        expect(plain(cardDetail(action, ctx))).toBe("1 setting change: *Threshold*");
    });
    it("a handover to the voters and a nomination", () => {
        expect(plain(cardDetail({type: "nominate_admin", daoId: "4", nominee: "", toVoters: true}, ctx))).toBe("Hand it to its own voters");
        expect(plain(cardDetail({type: "nominate_admin", daoId: "4", nominee: OTHER, toVoters: false}, ctx))).toBe(`Nominate *${shortAddress(OTHER)}*`);
    });
});

describe("the token messages, read back in words (not as raw JSON)", () => {
    const HONEY = "factory/bze1x/honey";
    const admin: TokenAction = {type: "token_change_admin", denom: HONEY, token: "HONEY", newAdmin: OTHER};
    const renounce: TokenAction = {type: "token_change_admin", denom: HONEY, token: "HONEY", newAdmin: ""};
    const mint: TokenAction = {type: "token_mint", coin: {denom: HONEY, amount: "5000"}, to: DAO_ADDRESS};
    const burn: TokenAction = {type: "token_burn", coin: {denom: HONEY, amount: "20"}, from: DAO_ADDRESS};
    const metadata: TokenAction = {type: "token_set_metadata", denom: HONEY, token: "HONEY", name: "Honey", symbol: "HONEY", description: "", uri: ""};

    it("cardDetail names the account, the amount and the token", () => {
        expect(plain(cardDetail(admin, ctx))).toBe(`Make *${shortAddress(OTHER)}* the admin of *HONEY*`);
        expect(plain(cardDetail(renounce, ctx))).toBe("Give up the admin of *HONEY*");
        expect(plain(cardDetail(mint, ctx))).toBe(`Mint *5000 ${HONEY}* to *Founders*`);
        expect(plain(cardDetail(burn, ctx))).toBe(`Burn *20 ${HONEY}*`);
        expect(plain(cardDetail(metadata, ctx))).toBe("Change *HONEY*'s name / logo / description");
    });

    it("tokenTitle is the same sentence in one string, for the proposal page", () => {
        const who = (a: string) => (a === DAO_ADDRESS ? "Founders" : "Bob");
        const fmt = (c: {denom: string; amount: string}) => `${c.amount} HONEY`;
        expect(tokenTitle(admin, fmt, who)).toBe("Make Bob the admin of HONEY");
        expect(tokenTitle(renounce, fmt, who)).toBe("Give up the admin of HONEY");
        expect(tokenTitle(mint, fmt, who)).toBe("Mint 5000 HONEY to Founders");
        expect(tokenTitle(burn, fmt, who)).toBe("Burn 20 HONEY");
        expect(tokenTitle(metadata, fmt, who)).toBe("Change HONEY's name / logo / description");
    });
});
