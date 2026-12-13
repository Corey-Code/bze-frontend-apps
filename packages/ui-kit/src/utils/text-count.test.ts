import {describe, expect, it} from "vitest";
import {textCount} from "./text-count";

describe("textCount", () => {
    it("counts UTF-8 bytes and calls them characters", () => {
        expect(textCount("", 140)).toEqual({text: "0 / 140 characters", over: false, used: 0});
        expect(textCount("Hive Council", 64)).toEqual({text: "12 / 64 characters", over: false, used: 12});
        // an accent is 2 bytes, an emoji 4
        expect(textCount("é", 64).text).toBe("2 / 64 characters");
        expect(textCount("🐝", 64).text).toBe("4 / 64 characters");
        expect(textCount("a".repeat(1200), 5000).text).toBe("1,200 / 5,000 characters");
    });

    it("is not over at the limit", () => {
        expect(textCount("a".repeat(64), 64).over).toBe(false);
    });

    it("over the limit says why a short text can be too long", () => {
        // 40 characters, 80 bytes
        expect(textCount("é".repeat(40), 64)).toEqual({
            text: "80 / 64 characters. Too long: accents and emoji count as 2–4 characters.",
            over: true,
            used: 80,
        });
    });
});
