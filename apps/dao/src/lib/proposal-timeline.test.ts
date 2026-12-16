import {describe, expect, it} from "vitest";
import {buildTimeline, describeExecutionError, retryUntil} from "./proposal-timeline";
import type {ScanOutcome, SettleAttempt} from "./proposal-model";

const NOW = Date.parse("2026-11-01T00:00:00Z");
const params = {min_expedite_delay: "86400s"};
const base = {
    status: "VOTING" as const, expedited: false, daoType: "DAO_TYPE_STAKE", submitTime: "2026-10-30T10:00:00.000Z", submitHeight: "100",
    votingEnd: "2026-11-02T10:00:00.000Z", retryDeadline: null, outcome: null as ScanOutcome | null,
};
const outcome = (over: Partial<ScanOutcome>): ScanOutcome => ({
    settledHeight: null, settledTxHash: null, executed: null, executionError: null, expeditedEarly: null, depositRefunded: null,
    depositDestination: null, cancelledHeight: null, cleanedHeight: null, votesCount: 0, weightDenom: null, submitTxHash: null, ...over,
});
const kinds = (items: ReturnType<typeof buildTimeline>) => items.map((i) => i.kind);

describe("retry until", () => {
    const voting = {...base, msgs: [{"@type": "/cosmos.bank.v1beta1.MsgSend"}]};
    const withWindow = {...params, execution_window: "1209600s"};

    it("while voting: voting_end + the execution window, as the last upcoming step", () => {
        const items = buildTimeline(voting, withWindow, NOW);
        expect(kinds(items)).toEqual(["submitted", "voting-end", "settle-next", "retry-until"]);
        expect(items.at(-1)).toMatchObject({label: "If the actions fail, anyone can retry", time: "2026-11-16T10:00:00.000Z", upcoming: true});
        expect(retryUntil(voting, withWindow)).toBe("2026-11-16T10:00:00.000Z");
    });

    it("left out for a text-only proposal and without the module params", () => {
        expect(kinds(buildTimeline({...voting, msgs: []}, withWindow, NOW))).not.toContain("retry-until");
        expect(kinds(buildTimeline(voting, params, NOW))).not.toContain("retry-until");
        expect(kinds(buildTimeline(voting, null, NOW))).not.toContain("retry-until");
    });

    it("once the execution failed the chain's retry_deadline is used instead", () => {
        const failed = {...voting, status: "EXECUTION_FAILED" as const, votingEnd: "2026-10-31T10:00:00.000Z", retryDeadline: "2026-11-20T00:00:00.000Z"};
        const items = buildTimeline(failed, withWindow, NOW);
        expect(kinds(items)).not.toContain("retry-until");
        expect(items.find((i) => i.kind === "retry")).toMatchObject({time: "2026-11-20T00:00:00.000Z"});
        expect(retryUntil(failed, withWindow)).toBeNull();
    });
});

describe("buildTimeline", () => {
    it("a voting proposal: submitted with its block, voting ends in the future, then the settle anyone can send", () => {
        const items = buildTimeline(base, params, NOW);
        expect(items[0]).toMatchObject({kind: "submitted", height: 100});
        expect(items[1]).toMatchObject({kind: "voting-end", label: "Voting ends", upcoming: true});
        expect(items.at(-1)).toMatchObject({kind: "settle-next", label: "Settled: counted, and if it passed its actions run", time: base.votingEnd, upcoming: true});
    });

    it("a finished proposal has no settle still to come", () => {
        expect(kinds(buildTimeline({...base, status: "REJECTED"}, params, NOW))).not.toContain("settle-next");
    });

    it("an expedited stake proposal shows the earliest early settle (submission + the module's delay)", () => {
        const items = buildTimeline({...base, expedited: true}, params, NOW);
        expect(kinds(items)).toEqual(["submitted", "early", "voting-end"]);
        expect(items[1]).toMatchObject({time: "2026-10-31T10:00:00.000Z", upcoming: false});
    });

    it("a static list can settle early any time: its members are fixed, so there is no waiting time", () => {
        const items = buildTimeline({...base, expedited: true, daoType: "DAO_TYPE_STATIC_LIST"}, params, NOW);
        expect(kinds(items)).toEqual(["submitted", "early", "voting-end"]);
        expect(items[1]).toMatchObject({label: "Can settle early: member lists have no waiting time", time: null, detail: "Any time, once the expedite bars are met"});
    });

    it("without the module params the early step is left out", () => {
        expect(kinds(buildTimeline({...base, expedited: true}, null, NOW))).toEqual(["submitted", "voting-end"]);
    });

    it("an executed proposal: settled and executed at the settle's block, voting ended", () => {
        const items = buildTimeline({...base, status: "EXECUTED", outcome: outcome({settledHeight: 2000, executed: true})}, params, NOW);
        expect(kinds(items)).toEqual(["submitted", "voting-end", "settled", "executed"]);
        expect(items[1].label).toBe("Planned voting end (not reached)");
        expect(items[2]).toMatchObject({label: "Settled", height: 2000});
    });

    it("a settle before the end of voting reads as settled early", () => {
        const items = buildTimeline({...base, status: "EXECUTED", outcome: outcome({settledHeight: 1500, expeditedEarly: true})}, params, NOW);
        expect(items.find((i) => i.kind === "settled")!.label).toBe("Settled early");
    });

    it("a failed execution names its reason and the retry deadline", () => {
        const items = buildTimeline(
            {...base, status: "EXECUTION_FAILED", retryDeadline: "2026-11-16T10:00:00.000Z", outcome: outcome({settledHeight: 2000, executionError: "message failed: insufficient funds"})},
            params, NOW,
        );
        expect(kinds(items)).toEqual(["submitted", "voting-end", "settled", "failed", "retry"]);
        expect(items.find((i) => i.kind === "failed")!.detail).toContain("message failed");
        expect(items.at(-1)).toMatchObject({kind: "retry", upcoming: true});
    });

    it("cancelled and cleaned up", () => {
        const items = buildTimeline({...base, status: "CANCELLED", outcome: outcome({cancelledHeight: 300, cleanedHeight: 9000})}, params, NOW);
        expect(kinds(items)).toEqual(["submitted", "voting-end", "cancelled", "cleaned"]);
    });

    it("a proposal settled or cancelled before its end says the planned end was not reached, and a past end reads as ended", () => {
        const early = buildTimeline({...base, status: "EXECUTED", outcome: outcome({settledHeight: 1500, expeditedEarly: true})}, params, NOW);
        expect(early.find((i) => i.kind === "voting-end")).toMatchObject({label: "Planned voting end (not reached)", upcoming: false});
        const late = buildTimeline({...base, status: "REJECTED", votingEnd: "2026-10-31T10:00:00.000Z"}, params, NOW);
        expect(late.find((i) => i.kind === "voting-end")!.label).toBe("Voting ended");
    });

    it("a cancelled proposal shows it from the status alone, with the block when Scan has it", () => {
        expect(kinds(buildTimeline({...base, status: "CANCELLED"}, params, NOW))).toEqual(["submitted", "voting-end", "cancelled"]);
        expect(buildTimeline({...base, status: "CANCELLED"}, params, NOW).at(-1)).toMatchObject({label: "Cancelled", height: null});
        expect(buildTimeline({...base, status: "CANCELLED", outcome: outcome({cancelledHeight: 300})}, params, NOW).at(-1)).toMatchObject({height: 300});
    });

    it("without Scan only the chain's steps are shown", () => {
        expect(kinds(buildTimeline({...base, status: "REJECTED"}, params, NOW))).toEqual(["submitted", "voting-end"]);
    });
});

describe("buildTimeline with the real close time", () => {
    const early = {...base, expedited: true, outcome: outcome({settledHeight: 1500, expeditedEarly: true})};
    const PAST_END = Date.parse("2026-11-05T00:00:00Z");
    const voteEnd = (items: ReturnType<typeof buildTimeline>) => items.find((i) => i.kind === "voting-end")!;

    it("settled before its planned end: still 'not reached' once that end has passed, with the real day", () => {
        const items = buildTimeline({...early, status: "EXECUTED"}, params, PAST_END, {time: "2026-10-31T09:00:00Z", day: "31 Oct"});
        expect(voteEnd(items)).toMatchObject({label: "Planned voting end (not reached)", detail: "Settled early on 31 Oct, once it met the expedite bars."});
        expect(items.find((i) => i.kind === "settled")).toMatchObject({time: "2026-10-31T09:00:00Z", height: 1500});
    });

    it("cancelled before its planned end: 'Cancelled on <day>', and the Cancelled step carries the time", () => {
        const items = buildTimeline({...base, status: "CANCELLED", outcome: outcome({cancelledHeight: 300})}, params, PAST_END, {time: "2026-10-31T08:00:00Z", day: "31 Oct"});
        expect(voteEnd(items)).toMatchObject({label: "Planned voting end (not reached)", detail: "Cancelled on 31 Oct."});
        expect(items.find((i) => i.kind === "cancelled")).toMatchObject({time: "2026-10-31T08:00:00Z", height: 300});
    });

    it("settled after its planned end: voting ended, even while now is still before that end", () => {
        const items = buildTimeline({...base, status: "REJECTED", outcome: outcome({settledHeight: 2000})}, params, NOW, {time: "2026-11-02T11:00:00Z", day: "2 Nov"});
        expect(voteEnd(items)).toMatchObject({label: "Voting ended", detail: ""});
    });

    it("without the close time (Scan unreachable) the words are today's: the planned end against now", () => {
        expect(voteEnd(buildTimeline({...early, status: "EXECUTED"}, params, NOW, null))).toMatchObject({label: "Planned voting end (not reached)", detail: "It was settled early, once it met the expedite bars."});
        expect(voteEnd(buildTimeline({...early, status: "EXECUTED"}, params, PAST_END, null)).label).toBe("Voting ended");
        expect(voteEnd(buildTimeline({...early, status: "EXECUTED"}, params, PAST_END, {time: "not a time", day: ""})).label).toBe("Voting ended");
    });

    it("a close time is ignored while it votes", () => {
        expect(voteEnd(buildTimeline(base, params, NOW, {time: "2026-10-31T09:00:00Z", day: "31 Oct"}))).toMatchObject({label: "Voting ends", detail: ""});
    });
});

describe("buildTimeline with every settle from Scan", () => {
    const ended = {...base, votingEnd: "2026-10-31T10:00:00.000Z", msgs: [{"@type": "/cosmos.bank.v1beta1.MsgSend"}]};
    const attempt = (over: Partial<SettleAttempt>): SettleAttempt => ({
        height: 4555797, txHash: "9C8C", time: "2026-10-31T10:05:00Z", status: "EXECUTED", executed: true, executionError: null, expeditedEarly: false, ...over,
    });
    const steps = (items: ReturnType<typeof buildTimeline>) => items.slice(2).map(({kind, label, height, time, txHash, detail}) => ({kind, label, height, time, txHash, detail}));

    it("a single settle that executed: settled and executed at its block, with its time and transaction", () => {
        const items = buildTimeline({...ended, status: "EXECUTED", outcome: outcome({settledHeight: 4555797, executed: true, settles: [attempt({})]})}, params, NOW);
        expect(kinds(items)).toEqual(["submitted", "voting-end", "settled", "executed"]);
        expect(steps(items)).toEqual([
            {kind: "settled", label: "Settled", height: 4555797, time: "2026-10-31T10:05:00Z", txHash: "9C8C", detail: ""},
            {kind: "executed", label: "Actions executed", height: 4555797, time: "2026-10-31T10:05:00Z", txHash: "9C8C", detail: ""},
        ]);
    });

    it("a failed settle then a successful retry: the first settle keeps its block, the retry gets its own", () => {
        const settles = [
            attempt({status: "EXECUTION_FAILED", executed: false, executionError: "message failed: insufficient funds"}),
            attempt({height: 4555821, txHash: null, time: "2026-10-31T10:07:00Z"}),
        ];
        const items = buildTimeline({...ended, status: "EXECUTED", outcome: outcome({settledHeight: 4555821, executed: true, settles})}, params, NOW);
        expect(kinds(items)).toEqual(["submitted", "voting-end", "settled", "failed", "retried"]);
        expect(steps(items)).toEqual([
            {kind: "settled", label: "Settled", height: 4555797, time: "2026-10-31T10:05:00Z", txHash: "9C8C", detail: ""},
            {
                kind: "failed", label: "Execution failed", height: 4555797, time: "2026-10-31T10:05:00Z", txHash: "9C8C",
                detail: "Reason: a message failed (for example a spend from an empty treasury).",
            },
            {kind: "retried", label: "Retried: actions executed", height: 4555821, time: "2026-10-31T10:07:00Z", txHash: null, detail: ""},
        ]);
    });

    it("a failed settle, a failed retry, then an expiry", () => {
        const settles = [
            attempt({status: "EXECUTION_FAILED", executed: false, executionError: "message failed"}),
            attempt({height: 4555821, time: "2026-10-31T10:07:00Z", status: "EXECUTION_FAILED", executed: false, executionError: "something new"}),
            attempt({height: 4600000, time: "2026-11-01T00:00:00Z", status: "EXPIRED", executed: null}),
        ];
        const items = buildTimeline({...ended, status: "EXPIRED", outcome: outcome({settledHeight: 4600000, executionError: "something new", settles})}, params, NOW);
        expect(kinds(items)).toEqual(["submitted", "voting-end", "settled", "failed", "retried", "expired"]);
        expect(items[4]).toMatchObject({label: "Retried: failed again", height: 4555821, detail: "Reason: something new."});
        expect(items[5]).toMatchObject({label: "Expired", height: 4600000, time: "2026-11-01T00:00:00Z", detail: "Settled after the retry deadline: nothing ran."});
    });

    it("a failed settle and a failed retry still inside the window: the retry deadline comes after them", () => {
        const settles = [
            attempt({status: "EXECUTION_FAILED", executed: false, executionError: "message failed"}),
            attempt({height: 4555821, status: "EXECUTION_FAILED", executed: false, executionError: "message failed"}),
        ];
        const items = buildTimeline({...ended, status: "EXECUTION_FAILED", retryDeadline: "2026-11-16T10:00:00.000Z", outcome: outcome({settledHeight: 4555821, settles})}, params, NOW);
        expect(kinds(items)).toEqual(["submitted", "voting-end", "settled", "failed", "retried", "retry"]);
    });

    it("an expedited early settle reads as settled early", () => {
        const items = buildTimeline({...base, status: "EXECUTED", expedited: true, outcome: outcome({settledHeight: 1500, expeditedEarly: true, settles: [attempt({height: 1500, expeditedEarly: true})]})}, null, NOW);
        expect(kinds(items)).toEqual(["submitted", "voting-end", "settled", "executed"]);
        expect(items[1].label).toBe("Planned voting end (not reached)");
        expect(items[2]).toMatchObject({label: "Settled early", height: 1500, time: "2026-10-31T10:05:00Z"});
    });

    it("the chain says executed while Scan has only indexed the failed settle: the retry is said, without a block", () => {
        const settles = [attempt({status: "EXECUTION_FAILED", executed: false, executionError: "message failed"})];
        const items = buildTimeline({...ended, status: "EXECUTED", outcome: outcome({settledHeight: 4555797, settles})}, params, NOW);
        expect(kinds(items)).toEqual(["submitted", "voting-end", "settled", "failed", "retried"]);
        expect(items.at(-1)).toMatchObject({label: "Retried: actions executed", height: null, time: null});
        const expired = buildTimeline({...ended, status: "EXPIRED", outcome: outcome({settledHeight: 4555797, settles})}, params, NOW);
        expect(expired.at(-1)).toMatchObject({kind: "expired", label: "Expired", height: null});
    });

    it("a rejected settle says nothing ran; a retry of a status this app does not know is a plain settle", () => {
        const rejected = buildTimeline({...ended, status: "REJECTED", outcome: outcome({settledHeight: 4555797, settles: [attempt({status: "REJECTED", executed: null})]})}, params, NOW);
        expect(kinds(rejected)).toEqual(["submitted", "voting-end", "settled"]);
        expect(rejected[2].detail).toBe("Rejected: nothing ran.");
        const unknown = buildTimeline({...ended, status: "EXECUTION_FAILED", outcome: outcome({settles: [attempt({status: "EXECUTION_FAILED"}), attempt({height: 4555821, status: null})]})}, params, NOW);
        expect(unknown.at(-1)).toMatchObject({kind: "retried", label: "Settled", height: 4555821});
    });

    it("a Scan answer without settles, or with none, gives today's timeline", () => {
        const failed = {...ended, status: "EXECUTION_FAILED" as const, retryDeadline: "2026-11-16T10:00:00.000Z"};
        const old = buildTimeline({...failed, outcome: outcome({settledHeight: 2000, executionError: "message failed"})}, params, NOW);
        expect(kinds(old)).toEqual(["submitted", "voting-end", "settled", "failed", "retry"]);
        expect(old[2]).toMatchObject({label: "Settled", height: 2000, time: null});
        expect(old[3]).toMatchObject({label: "Execution failed", height: 2000, time: null});
        expect(buildTimeline({...failed, outcome: outcome({settledHeight: 2000, executionError: "message failed", settles: []})}, params, NOW)).toEqual(old);
    });
});

describe("describeExecutionError", () => {
    it.each([
        "unauthorized signer", "message not allowed", "execution nested too deep", "message panicked", "invalid message", "message failed",
    ])("explains the chain's fixed reason %s", (reason) => {
        const text = describeExecutionError(`${reason}: details`);
        expect(text).not.toContain(`(${reason})`);
        expect(text).not.toContain("details");
        expect(text.length).toBeGreaterThan(reason.length);
    });

    it("keeps an unknown error as it is and says nothing for none", () => {
        expect(describeExecutionError("something new")).toBe("something new");
        expect(describeExecutionError(null)).toBe("");
    });
});
