import {describe, expect, it} from "vitest";
import {
    endsIn,
    formatDateTimeUtc,
    formatDateUtc,
    formatPct,
    fractionPct,
} from "./format";

describe("percentages", () => {
    it("keeps one decimal and trims .0", () => {
        expect(formatPct("74.2857")).toBe("74.3%");
        expect(formatPct(50)).toBe("50%");
        expect(formatPct("100")).toBe("100%");
        expect(formatPct("nope")).toBe("");
    });

    it("reads chain fractions", () => {
        expect(fractionPct("0.334000000000000000")).toBe("33.4%");
        expect(fractionPct("0.500000000000000000")).toBe("50%");
        expect(fractionPct("0.667000000000000000")).toBe("66.7%");
    });
});

describe("dates", () => {
    it("writes date and time in UTC", () => {
        expect(formatDateTimeUtc("2026-10-20T10:13:59.778116570Z")).toBe("Oct 20, 2026, 10:13 UTC");
        expect(formatDateTimeUtc("2026-01-05T03:04:00+02:00")).toBe("Jan 5, 2026, 01:04 UTC");
    });

    it("writes the day in UTC", () => {
        expect(formatDateUtc("2026-07-21T23:30:00Z")).toBe("Jul 21, 2026");
        expect(formatDateUtc("2026-07-22T00:30:00+02:00")).toBe("Jul 21, 2026");
    });

    it("is empty for an unreadable time", () => {
        expect(formatDateTimeUtc("soon")).toBe("");
        expect(formatDateUtc("")).toBe("");
    });
});

describe("time left", () => {
    it("counts down to the end with the clock it is given", () => {
        const end = "2026-10-20T10:13:59Z";
        expect(endsIn(end, new Date("2026-10-17T12:00:00Z"))).toBe("2 days 22 hours");
        expect(endsIn(end, new Date("2026-10-20T07:08:00Z"))).toBe("3 hours 5 min");
        expect(endsIn(end, new Date("2026-10-20T10:13:30Z"))).toBe("less than a minute");
    });
});
