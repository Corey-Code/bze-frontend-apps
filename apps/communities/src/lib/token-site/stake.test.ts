import {describe, expect, it} from "vitest";

import {canStake, stakeIntro} from "./stake";

const POOL_SENTENCE = "Stake in the holders pool to share every reward it pays out each day.";
const PROGRAM_SENTENCE = "Stake in a reward program to earn its rewards.";

describe("canStake", () => {
    it("is false until something to stake in is known", () => {
        expect(canStake({})).toBe(false);
        expect(canStake({hasPool: false})).toBe(false);
        expect(canStake({hasPrograms: false})).toBe(false);
        expect(canStake({hasPool: false, hasPrograms: false})).toBe(false);
    });

    it("is true with a holders pool or a running program", () => {
        expect(canStake({hasPool: true})).toBe(true);
        expect(canStake({hasPrograms: true})).toBe(true);
        expect(canStake({hasPool: false, hasPrograms: true})).toBe(true);
        expect(canStake({hasPool: true, hasPrograms: false})).toBe(true);
    });
});

describe("stakeIntro", () => {
    it("speaks of the holders pool when there is one", () => {
        expect(stakeIntro({hasPool: true})).toBe(POOL_SENTENCE);
        expect(stakeIntro({hasPool: true, hasPrograms: true})).toBe(POOL_SENTENCE);
    });

    it("speaks of the reward programs when they are all there is", () => {
        expect(stakeIntro({hasPool: false, hasPrograms: true})).toBe(PROGRAM_SENTENCE);
    });

    it("has no intro without either, or while the pool is unknown", () => {
        expect(stakeIntro({hasPool: false, hasPrograms: false})).toBeUndefined();
        expect(stakeIntro({hasPool: false})).toBeUndefined();
        expect(stakeIntro({})).toBeUndefined();
        expect(stakeIntro({hasPrograms: true})).toBeUndefined();
    });
});
