import {describe, expect, it} from "vitest";
import type {DaoCoin, DaoParams, DaoProposalMessage} from "@bze/bze-ui-kit";
import {checkTreasury, treasuryWarnings, type TreasuryCheck} from "./treasury-check";

const DAO = "bze1daoaccount";
const PARAMS = {dao_creation_fee: {denom: "ubze", amount: "50000000"}} as Pick<DaoParams, "dao_creation_fee">;

const pay = (amount: string, denom = "ubze", from = DAO): DaoProposalMessage => ({
    "@type": "/cosmos.bank.v1beta1.MsgSend", from_address: from, to_address: "bze1desk", amount: [{denom, amount}],
});
const createSubDao = (creator = DAO): DaoProposalMessage => ({
    "@type": "/bze.dao.MsgCreateDao", creator, admin: creator, type: "DAO_TYPE_STATIC_LIST", name: "Garden club", members: ["bze1m"],
});
const rename: DaoProposalMessage = {"@type": "/bze.dao.MsgUpdateMetadata", authority: DAO, dao_id: "4", name: "New name", description: ""};

const check = (msgs: DaoProposalMessage[], treasury: DaoCoin[] | null, params: Pick<DaoParams, "dao_creation_fee"> | null = PARAMS): TreasuryCheck =>
    checkTreasury({msgs, daoAddress: DAO, treasury, params});

/** "47.5 BZE" for ubze (6 decimals), the raw amount and denom otherwise, like the page's exact format. */
const format = (c: DaoCoin) => (c.denom === "ubze" ? `${Number(c.amount) / 1e6} BZE` : `${c.amount} ${c.denom}`);

describe("checkTreasury", () => {
    it("a single payment the treasury cannot cover is short by the difference", () => {
        expect(check([pay("80000000")], [{denom: "ubze", amount: "47500000"}])).toEqual({
            state: "short",
            spend: [{denom: "ubze", amount: "80000000"}],
            shortfalls: [{denom: "ubze", needed: "80000000", held: "47500000", short: "32500000"}],
            payments: 1,
            creations: 0,
        });
    });

    it("a single payment the treasury covers (exactly) is covered", () => {
        expect(check([pay("80000000")], [{denom: "ubze", amount: "80000000"}])).toEqual({state: "covered", spend: [{denom: "ubze", amount: "80000000"}]});
        expect(check([pay("80000000")], [{denom: "ubze", amount: "90000000"}]).state).toBe("covered");
    });

    it("two payments of one token are added up: each fits, together they do not", () => {
        const result = check([pay("30000000"), pay("30000000")], [{denom: "ubze", amount: "47500000"}]);
        expect(result.state).toBe("short");
        expect(result.state === "short" && result.shortfalls).toEqual([{denom: "ubze", needed: "60000000", held: "47500000", short: "12500000"}]);
        expect(result.state === "short" && result.payments).toBe(2);
    });

    it("several tokens: only the short ones are listed, and a token the treasury does not hold counts as 0", () => {
        const result = check(
            [pay("10000000"), pay("5", "uusdc"), pay("7", "uatom")],
            [{denom: "ubze", amount: "20000000"}, {denom: "uusdc", amount: "2"}],
        );
        expect(result.state === "short" && result.shortfalls).toEqual([
            {denom: "uusdc", needed: "5", held: "2", short: "3"},
            {denom: "uatom", needed: "7", held: "0", short: "7"},
        ]);
    });

    it("funding a SubDAO: its creation fee leaves the treasury, added to the payments of the same token", () => {
        const result = check([createSubDao(), pay("10000000")], [{denom: "ubze", amount: "55000000"}]);
        expect(result).toEqual({
            state: "short",
            spend: [{denom: "ubze", amount: "60000000"}],
            shortfalls: [{denom: "ubze", needed: "60000000", held: "55000000", short: "5000000"}],
            payments: 1,
            creations: 1,
        });
        expect(check([createSubDao()], [{denom: "ubze", amount: "50000000"}]).state).toBe("covered");
    });

    it("a SubDAO creation without readable params, or created by another account, is unknown", () => {
        expect(check([createSubDao()], [{denom: "ubze", amount: "1"}], null)).toEqual({state: "unknown"});
        expect(check([createSubDao("bze1someoneelse")], [{denom: "ubze", amount: "1"}])).toEqual({state: "unknown"});
    });

    it("messages that spend nothing from the treasury are read as nothing; a send from another account takes nothing from it", () => {
        expect(check([rename], [])).toEqual({state: "covered", spend: []});
        expect(check([pay("80000000", "ubze", "bze1other")], [])).toEqual({state: "covered", spend: []});
    });

    it("an unknown message makes the whole answer unknown, never short or covered", () => {
        const delegate: DaoProposalMessage = {"@type": "/cosmos.staking.v1beta1.MsgDelegate", delegator_address: DAO, validator_address: "bzevaloper1", amount: {denom: "ubze", amount: "1"}};
        expect(check([pay("80000000"), delegate], [{denom: "ubze", amount: "1"}])).toEqual({state: "unknown"});
        const adminExecute: DaoProposalMessage = {"@type": "/bze.dao.MsgAdminExecute", admin: DAO, dao_id: "12", msgs: []};
        expect(check([adminExecute], [{denom: "ubze", amount: "1"}])).toEqual({state: "unknown"});
        // a payment whose amount cannot be read is not a payment of 0
        expect(check([pay("lots")], [{denom: "ubze", amount: "1"}])).toEqual({state: "unknown"});
    });

    it("an unreadable balance, or an unknown DAO account, makes no claim", () => {
        expect(check([pay("80000000")], null)).toEqual({state: "unknown"});
        expect(checkTreasury({msgs: [pay("80000000")], daoAddress: null, treasury: [], params: PARAMS})).toEqual({state: "unknown"});
    });

    it("reads camelCase fields too (Scan may send either spelling)", () => {
        const camel = {"@type": "/cosmos.bank.v1beta1.MsgSend", fromAddress: DAO, toAddress: "bze1desk", amount: [{denom: "ubze", amount: "80000000"}]} as DaoProposalMessage;
        expect(check([camel], [{denom: "ubze", amount: "47500000"}]).state).toBe("short");
    });
});

describe("checkTreasury: a kept deposit the settle sends to the treasury before the actions run", () => {
    type Proposal = NonNullable<Parameters<typeof checkTreasury>[0]["proposal"]>;
    const DEPOSIT = {denom: "ubze", amount: "40000000"};
    const proposal = (deposit_refund_policy: string | null, kept_deposit_destination: string | null, status = "VOTING", deposit: DaoCoin | null = DEPOSIT): Proposal =>
        ({status, deposit, config: {deposit_refund_policy, kept_deposit_destination}}) as unknown as Proposal;
    // 80 BZE paid from a treasury of 47.5 BZE: short by 32.5 BZE without the 40 BZE deposit, covered with it
    const run = (p: Proposal | null, treasury: DaoCoin[] = [{denom: "ubze", amount: "47500000"}], msgs = [pay("80000000")]) =>
        checkTreasury({msgs, daoAddress: DAO, treasury, params: PARAMS, proposal: p});

    it("NEVER refunded and kept in the TREASURY: the deposit counts as held at the first settle (a settle, an early settle, a vote-and-settle)", () => {
        expect(run(proposal("NEVER", "TREASURY"))).toEqual({state: "covered", spend: [{denom: "ubze", amount: "80000000"}]});
        // still short when the deposit is not enough: `held` is the balance now, the deposit only lowers what is missing
        expect(run(proposal("NEVER", "TREASURY"), [{denom: "ubze", amount: "10000000"}])).toMatchObject({
            state: "short", shortfalls: [{denom: "ubze", needed: "80000000", held: "10000000", short: "30000000"}],
        });
        // a treasury that does not hold the token yet gets it from the deposit alone
        expect(run(proposal("NEVER", "TREASURY"), [], [pay("40000000")]).state).toBe("covered");
    });

    it("counts only in the deposit's own token", () => {
        expect(run(proposal("NEVER", "TREASURY"), [{denom: "uusdc", amount: "1"}], [pay("5", "uusdc")])).toMatchObject({
            state: "short", shortfalls: [{denom: "uusdc", needed: "5", held: "1", short: "4"}],
        });
    });

    it("refunded on a pass (ONLY_PASSED, ALWAYS) or burned: the treasury gets nothing", () => {
        for (const p of [proposal("ONLY_PASSED", "TREASURY"), proposal("ALWAYS", "TREASURY"), proposal("NEVER", "BURN")]) {
            expect(run(p)).toMatchObject({state: "short", shortfalls: [{denom: "ubze", held: "47500000"}]});
        }
    });

    it("a retry: the deposit left at the first settle and the balance already holds it", () => {
        expect(run(proposal("NEVER", "TREASURY", "EXECUTION_FAILED"))).toMatchObject({state: "short", shortfalls: [{denom: "ubze", held: "47500000"}]});
    });

    it("the warning names the treasury's balance now, not the deposit on its way in", () => {
        const w = treasuryWarnings(run(proposal("NEVER", "TREASURY"), [{denom: "ubze", amount: "10000000"}]), format, "13 Nov, 11:20 UTC");
        expect(w.settle).toBe("The treasury holds 10 BZE and this proposal pays 80 BZE. Settling now records the result, but the payment fails. It can be retried until 13 Nov, 11:20 UTC once the treasury has the funds.");
    });

    it("a deposit of 0 is the same as no deposit", () => {
        expect(run(proposal("NEVER", "TREASURY", "VOTING", {denom: "ubze", amount: "0"}))).toEqual(run(proposal("NEVER", "TREASURY", "VOTING", null)));
        expect(run(proposal("NEVER", "TREASURY", "VOTING", {denom: "ubze", amount: "0"}), [], [pay("1")])).toMatchObject({state: "short", shortfalls: [{held: "0", short: "1"}]});
    });

    it("unknown rules, or no deposit, count nothing", () => {
        for (const p of [proposal(null, "TREASURY"), proposal("NEVER", null), proposal("NEVER", "TREASURY", "VOTING", null), null]) {
            expect(run(p).state).toBe("short");
        }
    });
});

describe("treasuryWarnings", () => {
    it("short: the settle and retry sentences with the token's ticker and display decimals", () => {
        const w = treasuryWarnings(check([pay("80000000")], [{denom: "ubze", amount: "47500000"}]), format, "6 Dec, 13:00 UTC");
        expect(w.settle).toBe("The treasury holds 47.5 BZE and this proposal pays 80 BZE. Settling now records the result, but the payment fails. It can be retried until 6 Dec, 13:00 UTC once the treasury has the funds.");
        expect(w.retry).toBe("The treasury still holds only 47.5 BZE of the 80 BZE this pays, so a retry now fails again and you pay the fee for nothing.");
    });

    it("several short tokens are listed together; an unknown deadline says the retry deadline", () => {
        const w = treasuryWarnings(check([pay("5", "uusdc"), pay("7", "uatom")], [{denom: "uusdc", amount: "2"}]), format, "");
        expect(w.settle).toBe("The treasury holds 2 uusdc and 0 uatom, and this proposal pays 5 uusdc and 7 uatom. Settling now records the result, but the payments fail. It can be retried until the retry deadline once the treasury has the funds.");
        expect(w.retry).toBe("The treasury still holds only 2 uusdc of the 5 uusdc and 0 uatom of the 7 uatom this pays, so a retry now fails again and you pay the fee for nothing.");
    });

    it("a retry deadline that has already passed: it can't be retried, with the same date text", () => {
        const w = treasuryWarnings(check([pay("80000000")], [{denom: "ubze", amount: "47500000"}]), format, "13 Nov, 11:20 UTC", true);
        expect(w.settle).toBe("The treasury holds 47.5 BZE and this proposal pays 80 BZE. Settling now records the result, but the payment fails. It can't be retried: the retry window closed on 13 Nov, 11:20 UTC.");
        expect(w.retry).toBe("The treasury still holds only 47.5 BZE of the 80 BZE this pays, so a retry now fails again and you pay the fee for nothing.");
    });

    it("a SubDAO's fee says creating it fails", () => {
        const w = treasuryWarnings(check([createSubDao()], [{denom: "ubze", amount: "1000000"}]), format, "");
        expect(w.settle).toContain("but creating the SubDAO fails.");
    });

    it("covered or unknown: nothing to say", () => {
        expect(treasuryWarnings(check([pay("1")], [{denom: "ubze", amount: "1"}]), format, "")).toEqual({settle: "", retry: ""});
        expect(treasuryWarnings(check([pay("1")], null), format, "")).toEqual({settle: "", retry: ""});
    });
});
