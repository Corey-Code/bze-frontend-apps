import {describe, expect, it} from "vitest";
import type {CreateDaoArgs} from "@bze/bze-ui-kit";
import {ctxWith, DAO, DAO_ADDRESS, OTHER, PARAMS, WALLET} from "@/test/composer-fixtures";
import {composeAction} from "./compose-action";
import {findAction} from "./registry";
import {CREATE_SUB_DAO_ID, createSubDaoEntry, draftFromField, subDaoFields, treasurySpend} from "./create-sub-dao";
import {payEntry} from "./pay";

const ARGS: CreateDaoArgs = {
    creator: DAO_ADDRESS,
    admin: DAO_ADDRESS,
    type: "DAO_TYPE_STAKE",
    name: "Bounty Board",
    description: "",
    config: {
        min_quorum: "0.400000000000000000", threshold: "0.500000000000000000", voting_period: "604800s", allow_expedite: false,
        expedited_period: "86400s", expedite_quorum: "0.400000000000000000", expedite_threshold: "0.500000000000000000", open_submission: false,
        proposal_cost: null, proposal_deposit: null, deposit_refund_policy: "ALWAYS", cost_destination: "BURN", kept_deposit_destination: "TREASURY",
    },
    members: [],
    electorate: {sr_ids: [], dr_denom: ""},
};
const fieldsOf = (over: Partial<CreateDaoArgs> = {}) => ({args: JSON.stringify({...ARGS, ...over}), draft: ""});
const RICH = [{denom: "ubze", amount: "90000000000"}];

describe("the Create a SubDAO entry", () => {
    it("is offered wherever the page read the DAO, and not on a bare list", () => {
        expect(createSubDaoEntry.available(DAO, ctxWith())).toBe(true);
        expect(createSubDaoEntry.available(DAO)).toBe(false);
    });

    it("asks for the wizard first", () => {
        expect(createSubDaoEntry.validate(createSubDaoEntry.initialFields(ctxWith()), ctxWith())).toBe("Set the SubDAO up first.");
    });

    it("builds the MsgCreateDao the wizard set up: this DAO is creator and admin", () => {
        const ctx = ctxWith({treasury: RICH});
        const composed = composeAction({key: "k", type: CREATE_SUB_DAO_ID, fields: fieldsOf()}, ctx, findAction);
        expect(composed.error).toBeUndefined();
        expect(composed.msg?.typeUrl).toBe("/bze.dao.MsgCreateDao");
        expect(composed.msg?.value).toMatchObject({creator: DAO_ADDRESS, admin: DAO_ADDRESS, name: "Bounty Board", members: []});
        expect(composed.warnings).toEqual([]);
    });

    it("sends a saved name without spaces at the start and end", () => {
        expect(createSubDaoEntry.build(fieldsOf({name: "  Bounty Board "}), ctxWith({treasury: RICH})).value).toMatchObject({name: "Bounty Board"});
    });

    it("refuses a SubDAO set up for another DAO (a restored draft of another composer)", () => {
        expect(createSubDaoEntry.validate(fieldsOf({creator: OTHER, admin: OTHER}), ctxWith())).toBe("This SubDAO was set up for another DAO, not Founders. Remove it and add it again.");
        expect(createSubDaoEntry.validate(fieldsOf({admin: WALLET}), ctxWith())).toMatch(/set up for another DAO/);
    });

    it("checks what the chain checks: a member list needs a member, names and rules are valid", () => {
        expect(createSubDaoEntry.validate(fieldsOf({type: "DAO_TYPE_STATIC_LIST", electorate: null, members: []}), ctxWith())).toBe("Add at least one member.");
        expect(createSubDaoEntry.validate(fieldsOf({type: "DAO_TYPE_STATIC_LIST", electorate: null, members: [WALLET]}), ctxWith({treasury: RICH}))).toBeUndefined();
        expect(createSubDaoEntry.validate(fieldsOf({name: ""}), ctxWith())).toBeTruthy();
        expect(createSubDaoEntry.validate(fieldsOf({name: "   "}), ctxWith())).toBe("Enter a name.");
        expect(createSubDaoEntry.validate(fieldsOf({config: {...ARGS.config, voting_period: "60s"}}), ctxWith())).toBeTruthy();
    });

    it("treats the stored fields as untrusted: anything malformed asks to add it again", () => {
        const bad = "The saved SubDAO could not be read. Remove this action and add it again.";
        const ctx = ctxWith({treasury: RICH});
        for (const args of ["{", "[]", JSON.stringify({...ARGS, members: "x"}), JSON.stringify({...ARGS, type: "DAO_TYPE_OTHER"}), JSON.stringify({...ARGS, electorate: {sr_ids: [1]}})]) {
            expect(createSubDaoEntry.validate({args, draft: ""}, ctx)).toBe(bad);
            expect(() => createSubDaoEntry.build({args, draft: ""}, ctx)).toThrow(bad);
        }
        expect(createSubDaoEntry.validate(fieldsOf({config: {...ARGS.config, voting_period: "soon"}}), ctxWith())).toBe("Enter valid voting periods.");
        expect(draftFromField("[]")).toBeUndefined();
        expect(draftFromField("")).toBeUndefined();
    });

    it("a short treasury is a warning in a proposal, an error when it runs at once", () => {
        const short = ctxWith({treasury: [{denom: "ubze", amount: "30000000000"}]});
        expect(createSubDaoEntry.validate(fieldsOf(), short)).toBeUndefined();
        expect(createSubDaoEntry.warnings!(fieldsOf(), short)).toEqual([expect.stringContaining("The treasury holds less than the 50,000 BZE creation fee today.")]);
        const now = {...short, runsNow: true};
        expect(createSubDaoEntry.validate(fieldsOf(), now)).toBe("The treasury holds less than the 50,000 BZE creation fee. Add funds first: this runs now, all or nothing.");
        expect(createSubDaoEntry.validate(fieldsOf(), {...now, treasury: null})).toMatch(/could not be read/);
        // an unknown treasury is never "short" in a proposal
        expect(createSubDaoEntry.warnings!(fieldsOf(), ctxWith({treasury: null}))).toEqual([]);
    });

    it("keeps the wizard's draft next to the message, to reopen it", () => {
        const draft = {type: "DAO_TYPE_STAKE", name: "Bounty Board", rules: {}, electorate: {sr_ids: [], dr_denom: ""}} as never;
        const fields = subDaoFields({args: ARGS, draft});
        expect(createSubDaoEntry.build(fields, ctxWith({treasury: RICH})).value).toMatchObject({creator: DAO_ADDRESS, admin: DAO_ADDRESS, name: "Bounty Board"});
        expect(draftFromField(fields.draft)).toEqual(draft);
    });
});

describe("what a list takes from the treasury", () => {
    it("adds the DAO's own payments and the fee of each SubDAO it creates", () => {
        const ctx = ctxWith();
        const pay = payEntry.build({denom: "ubze", amount: "2", to: OTHER}, ctx);
        const otherSender = {typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: {fromAddress: OTHER, toAddress: WALLET, amount: [{denom: "ubze", amount: "5"}]}};
        const create = createSubDaoEntry.build(fieldsOf(), ctx);
        expect(treasurySpend([pay, otherSender, create], {dao: DAO, params: PARAMS})).toEqual([{denom: "ubze", amount: "50002000000"}]);
        expect(treasurySpend([], {dao: DAO, params: PARAMS})).toEqual([]);
    });
});
