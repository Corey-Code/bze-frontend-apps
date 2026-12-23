import { describe, expect, it } from "vitest";
import { formatApr, splitEarnAssets } from "./staking-table";

describe("formatApr", () => {
    it("shows a dash when the APR is unknown", () => {
        expect(formatApr(undefined)).toBe("—");
    });

    it("shows a dash when the APR is not a finite number", () => {
        expect(formatApr(NaN)).toBe("—");
        expect(formatApr(Infinity)).toBe("—");
        expect(formatApr(-Infinity)).toBe("—");
    });

    it("keeps 4 decimals below 1", () => {
        expect(formatApr(0)).toBe("≈0.0000%");
        expect(formatApr(0.5)).toBe("≈0.5000%");
        expect(formatApr(0.1234)).toBe("≈0.1234%");
        expect(formatApr(0.99994)).toBe("≈0.9999%");
    });

    it("switches to 2 decimals at 1, also when the value rounds up to 1", () => {
        expect(formatApr(1)).toBe("≈1.00%");
        expect(formatApr(0.99996)).toBe("≈1.00%");
        expect(formatApr(42.5)).toBe("≈42.50%");
    });

    it("uses thousands separators and 2 decimals around 10,000", () => {
        expect(formatApr(6833.2)).toBe("≈6,833.20%");
        expect(formatApr(9_999.99)).toBe("≈9,999.99%");
        expect(formatApr(10_000)).toBe("≈10,000.00%");
        expect(formatApr(24_013.4)).toBe("≈24,013.40%");
    });

    it("keeps the full form up to 1 million", () => {
        expect(formatApr(999_999.99)).toBe("≈999,999.99%");
    });

    it("uses the short form from 1 million, also when the value rounds up to it", () => {
        expect(formatApr(999_999.996)).toBe("≈1M%");
        expect(formatApr(1_000_000)).toBe("≈1M%");
        expect(formatApr(1_200_000)).toBe("≈1.2M%");
    });
});

describe("splitEarnAssets", () => {
    it("names a single prize and leaves nothing over", () => {
        expect(splitEarnAssets(["ufmc"])).toEqual({shown: ["ufmc"], remaining: 0});
    });

    it("names two or three prizes in the row's order, with no leftover count", () => {
        expect(splitEarnAssets(["ufmc", "uvdl"])).toEqual({shown: ["ufmc", "uvdl"], remaining: 0});
        expect(splitEarnAssets(["ufmc", "uvdl", "ubze"])).toEqual({shown: ["ufmc", "uvdl", "ubze"], remaining: 0});
    });

    it("keeps the first three prizes and counts the rest", () => {
        expect(splitEarnAssets(["ufmc", "uvdl", "ubze", "uatom"])).toEqual({
            shown: ["ufmc", "uvdl", "ubze"],
            remaining: 1,
        });
        expect(splitEarnAssets(["a", "b", "c", "d", "e"])).toEqual({shown: ["a", "b", "c"], remaining: 2});
    });

    it("does not reorder the prizes", () => {
        expect(splitEarnAssets(["uvdl", "ufmc", "ubze", "uctl"]).shown).toEqual(["uvdl", "ufmc", "ubze"]);
    });
});
