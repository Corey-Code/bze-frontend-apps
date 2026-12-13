import {describe, expect, it} from "vitest";
import {CONFIG, DAO, STAKE_DAO} from "@/test/composer-fixtures";
import {expeditedExplanation} from "./expedite";

describe("expeditedExplanation", () => {
    it("states a member list's own period and bars, against all its members", () => {
        const {full, short} = expeditedExplanation(DAO, "43200s");
        expect(full).toBe("Shorter vote (1 day) that can settle early once 60% of all members have voted and yes is more than 70% of ALL members (not just of the votes cast). Use it for urgent things.");
        expect(short).toBe("1-day vote that can settle early.");
        expect(expeditedExplanation({...DAO, config: {...CONFIG, expedited_period: "172800s"}}, "0s").short).toBe("2-day vote that can settle early.");
        expect(expeditedExplanation({...DAO, config: {...CONFIG, expedited_period: "43200s"}}, "0s").short).toBe("12-hour vote that can settle early.");
        expect(expeditedExplanation({...DAO, config: {...CONFIG, expedited_period: "5400s"}}, "0s").short).toBe("Shorter vote (1 hour 30 minutes) that can settle early.");
    });

    it("a stake DAO adds the minimum delay before an early settle and counts voting power", () => {
        const {full} = expeditedExplanation(STAKE_DAO, "43200s");
        expect(full).toContain("settle early, at the earliest 12 hours after submission, once 60% of all voting power has voted");
        expect(full).toContain("more than 70% of ALL voting power");
    });

    it("does not guess when a duration cannot be read", () => {
        const {full, short} = expeditedExplanation({...STAKE_DAO, config: {...CONFIG, expedited_period: "?"}}, "?");
        expect(full).toContain("Shorter vote (the expedited period)");
        expect(full).toContain("at the earliest the minimum expedite delay after submission");
        expect(short).toBe("Shorter vote (the expedited period) that can settle early.");
    });

    it("a stake DAO whose expedited vote ends before the delay never says it can settle early", () => {
        // 6 hours expedited, 12 hours delay
        const {full, short} = expeditedExplanation({...STAKE_DAO, config: {...CONFIG, expedited_period: "21600s"}}, "43200s");
        expect(full).toBe("Shorter vote (6 hours). It ends before a stakers' DAO can settle it early (at the earliest 12 hours after submission), so the normal turnout and yes share decide it.");
        expect(short).toBe("6-hour vote.");
        expect(full).not.toContain("can settle early once");
        // a member list has no delay
        expect(expeditedExplanation({...DAO, config: {...CONFIG, expedited_period: "21600s"}}, "43200s").short).toBe("6-hour vote that can settle early.");
        // exactly the delay can settle early
        expect(expeditedExplanation({...STAKE_DAO, config: {...CONFIG, expedited_period: "43200s"}}, "43200s").full).toContain("that can settle early, at the earliest 12 hours");
    });

    it("an expedited vote as long as the normal vote is not called shorter", () => {
        const same = {...CONFIG, expedited_period: CONFIG.voting_period};
        const {full} = expeditedExplanation({...DAO, config: same}, "0s");
        expect(full).toMatch(/^Vote \(3 days, as long as a normal vote\) that can settle early once/);
        expect(full).not.toContain("Shorter");
        expect(expeditedExplanation({...DAO, config: {...same, voting_period: "5400s", expedited_period: "5400s"}}, "0s").short).toBe("Vote (1 hour 30 minutes) that can settle early.");
    });
});
