import {describe, expect, it} from "vitest";
import {describeHistoryRow, historyRowKey, proposalsToRead} from "./dao-history-rows";

const DAO = "bze1daoaddressxxxxxxxxxxxxxxxxxxxxxxxxxxx";
const ctx = {
    daoId: "2",
    daoAddress: DAO,
    nameOf: (a: string) => (a === "bze1named" ? "Alice" : undefined),
    formatCoin: (c: {denom: string; amount: string}) => `${c.amount} ${c.denom}`,
};
const row = (type: string, attrs: unknown, extra: {message?: unknown; proposal_id?: number | null} = {}) => ({type, attrs, ...extra});

describe("describeHistoryRow: settles", () => {
    it("names the proposal and how it ended, links it, and carries no raw extras", () => {
        expect(describeHistoryRow(row("ProposalSettled", {proposal_id: 12, status: "executed", executed: true}, {message: null, proposal_id: 12}), ctx))
            .toEqual({title: "Proposal #12 passed and its actions ran", details: [], icon: "proposal", meta: "", proposalId: "12"});
        expect(describeHistoryRow(row("ProposalSettled", {proposal_id: 3, status: "execution_failed", execution_error: "  out of funds "}), ctx).details).toEqual(["Error: out of funds"]);
        expect(describeHistoryRow(row("ProposalSettled", {proposal_id: 3, status: "something_new"}), ctx).title).toBe("Proposal #3 was settled");
        expect(describeHistoryRow(row("ProposalSettled", {proposal_id: 4, status: "rejected", executed: false}), ctx)).toMatchObject({title: "Proposal #4 was rejected", details: [], proposalId: "4"});
        expect(describeHistoryRow(row("ProposalSettled", {proposal_id: 5, status: "expired"}), ctx)).toMatchObject({
            title: "Proposal #5 expired",
            details: ["It passed but its actions never ran before the retry deadline."],
            proposalId: "5",
        });
    });

    it("an id that is not a positive integer links nothing", () => {
        for (const id of [0, -1, "1; DROP", "../x", null]) {
            const d = describeHistoryRow(row("ProposalSettled", {proposal_id: id, status: "rejected"}), ctx);
            expect(d.proposalId).toBeNull();
            expect(d.title).toBe("A proposal was settled");
        }
    });
});

describe("describeHistoryRow: changes with their message", () => {
    it("a direct rules update: the changed fields with their new values only", () => {
        const d = describeHistoryRow(row("EventDaoConfigUpdated", {fields: ["voting_period", "open_submission"]}, {
            message: {authority: "bze1named", dao_id: "2", config: {voting_period: "86400s", open_submission: true, min_quorum: "0.5"}}, proposal_id: null,
        }), ctx);
        expect(d.details).toEqual(["Changed: voting period → 1 day, who can propose → Anyone"]);
        expect(d.meta).toBe("voting_period, open_submission");
        expect(d.proposalId).toBeNull();
    });

    it("the rules update inside an authz exec or an admin execute, for this DAO only", () => {
        const update = (daoId: string) => ({"@type": "/bze.dao.MsgUpdateDaoConfig", authority: "bze1x", dao_id: daoId, config: {allow_expedite: true}});
        const ofThis = describeHistoryRow(row("EventDaoConfigUpdated", {fields: ["allow_expedite"]}, {message: {grantee: "bze1g", msgs: [update("7"), update("2")]}}), ctx);
        expect(ofThis.details).toEqual(["Changed: expedited voting → On"]);
        // two updates of this DAO in one message: which one made this row is unknown, the plain words stay
        const twice = describeHistoryRow(row("EventDaoConfigUpdated", {fields: ["allow_expedite"]}, {message: {grantee: "bze1g", msgs: [update("2"), update("2")]}}), ctx);
        expect(twice.details).toEqual(["Changed: expedited voting"]);
    });

    it("a change a proposal made links the proposal and never reads the settle message as the change", () => {
        const d = describeHistoryRow(row("EventDaoMetadataUpdated", {id: "2"}, {message: {sender: "bze1s", proposal_id: "9", name: "Not this"}, proposal_id: 9}), ctx);
        expect(d).toMatchObject({title: "Name and description changed", details: [], proposalId: "9"});
    });

    it("a rename: the new name", () => {
        expect(describeHistoryRow(row("EventDaoMetadataUpdated", {id: "2"}, {message: {authority: "bze1named", dao_id: "2", name: "Hive", description: "x"}}), ctx).details).toEqual(["Name → Hive"]);
    });

    it("an admin execute: what it ran, as the DAO", () => {
        const d = describeHistoryRow(row("EventAdminExecuted", {admin: "bze1named", msg_count: "2"}, {message: {admin: "bze1named", dao_id: "2", msgs: [
            {"@type": "/cosmos.bank.v1beta1.MsgSend", from_address: DAO, to_address: "bze1named", amount: [{denom: "ubze", amount: "5"}]},
            {"@type": "/bze.dao.MsgUpdateMetadata", authority: DAO, dao_id: "2", name: "Hive", description: ""},
        ]}}), ctx);
        expect(d.title).toBe("Alice ran 2 actions as this DAO");
        expect(d.details).toEqual(['Ran: pay 5 ubze to Alice, set its name to "Hive"']);
        expect(d.meta).toBe("2 messages");
    });

    it("an old answer (no message) and a block-level row (null) keep the plain words", () => {
        expect(describeHistoryRow(row("EventDaoConfigUpdated", {fields: ["min_quorum"]}), ctx).details).toEqual(["Changed: quorum"]);
        expect(describeHistoryRow(row("EventDaoConfigUpdated", {fields: ["min_quorum"]}, {message: null, proposal_id: null}), ctx).details).toEqual(["Changed: quorum"]);
    });
});

describe("a change a proposal made", () => {
    const msgs = [
        {"@type": "/bze.dao.MsgUpdateDaoConfig", authority: DAO, dao_id: "2", config: {min_quorum: "0.25", threshold: "0.5"}},
        {"@type": "/bze.dao.MsgUpdateDaoConfig", authority: "bze1sub", dao_id: "7", config: {min_quorum: "0.9"}},
    ];

    it("reads the new values from the proposal's messages, for this DAO only", () => {
        const d = describeHistoryRow(row("EventDaoConfigUpdated", {fields: ["min_quorum"]}, {message: {sender: "bze1s", proposal_id: "9"}, proposal_id: 9}), ctx, msgs);
        expect(d).toMatchObject({details: ["Changed: quorum → 25%"], proposalId: "9"});
    });

    it("without the proposal's messages (not read yet, or unreadable) keeps the plain words", () => {
        for (const m of [undefined, null]) {
            expect(describeHistoryRow(row("EventDaoConfigUpdated", {fields: ["min_quorum"]}, {message: {sender: "bze1s"}, proposal_id: 9}), ctx, m).details).toEqual(["Changed: quorum"]);
        }
    });

    it("proposalsToRead: the proposals of the page's rules and name changes, once each", () => {
        expect(proposalsToRead([
            {type: "EventDaoConfigUpdated", proposal_id: 9},
            {type: "EventDaoMetadataUpdated", proposal_id: 9},
            {type: "bze.dao.EventDaoMetadataUpdated", proposal_id: 11},
            {type: "EventDaoMembersUpdated", proposal_id: 12},
            {type: "ProposalSettled", proposal_id: 13},
            {type: "EventDaoConfigUpdated", proposal_id: null},
            {type: "EventDaoConfigUpdated"},
        ])).toEqual(["9", "11"]);
    });
});

describe("historyRowKey", () => {
    it("tells apart a settle, another settle and a change at the same position", () => {
        const at = {height: 9, tx_index: 0, msg_index: 1, seq: 0};
        const keys = [
            historyRowKey({...at, type: "ProposalSettled", attrs: {proposal_id: 4}}),
            historyRowKey({...at, type: "ProposalSettled", attrs: {proposal_id: 5}}),
            historyRowKey({...at, type: "EventDaoConfigUpdated", attrs: {}}),
        ];
        expect(new Set(keys).size).toBe(3);
    });
});
