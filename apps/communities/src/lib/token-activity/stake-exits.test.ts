import {describe, expect, it} from "vitest";

import {exitsOfPage, exitsOfSummary, exitUnlock, tokenExit} from "./stake-exits";
import {MSG} from "./tags";
import type {ScanTxSummary} from "./types";

const DENOM = "factory/bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l/noadmin";
const OTHER = "factory/bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l/uctr";
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-13T12:00:00Z");

const item = (over: Partial<ScanTxSummary> = {}): ScanTxSummary => ({
    height: 10, tx_index: 0, hash: "AB", time: "2026-12-10T10:00:00Z", success: true, msg_count: 1, msg_types: [MSG.exitDenomReward],
    fee: [], signer: "bze1x", first_message: {type_url: MSG.exitDenomReward, module: "rewards", body: {denom: DENOM}}, ...over,
});

describe("exitsOfPage", () => {
    it("keeps executed transactions of the type and tells whether Scan honoured the filter", () => {
        expect(exitsOfPage([item(), item({hash: "CD", success: false})], MSG.exitDenomReward)).toEqual({matches: [item()], honoured: true});
        expect(exitsOfPage([item(), item({hash: "EF", msg_types: [MSG.send]})], MSG.exitDenomReward)).toEqual({matches: [item()], honoured: false});
    });
});

describe("exitsOfSummary", () => {
    it("trusts first_message only in a one-message transaction", () => {
        expect(exitsOfSummary(item())).toEqual([{kind: "pool", denom: DENOM}]);
        expect(exitsOfSummary(item({msg_count: 2}))).toBeUndefined();
        expect(exitsOfSummary(item({msg_types: [MSG.exitStaking], first_message: {type_url: MSG.exitStaking, module: "rewards", body: {reward_id: "0007"}}})))
            .toEqual([{kind: "program", rewardId: "0007"}]);
    });
});

describe("tokenExit", () => {
    it("picks the token's pool exit first, else a program staking it", () => {
        const programs = new Map([["0007", DENOM], ["0008", OTHER]]);
        expect(tokenExit([{kind: "program", rewardId: "0007"}, {kind: "pool", denom: DENOM}], DENOM, programs)).toEqual({kind: "pool", denom: DENOM});
        expect(tokenExit([{kind: "pool", denom: OTHER}, {kind: "program", rewardId: "0007"}], DENOM, programs)).toEqual({kind: "program", rewardId: "0007"});
        expect(tokenExit([{kind: "program", rewardId: "0008"}, {kind: "program", rewardId: "0009"}], DENOM, programs)).toBeUndefined();
    });
});

describe("exitUnlock", () => {
    const time = new Date(NOW.getTime() - DAY).toISOString();

    it("has no line without a lock", () => {
        expect(exitUnlock({exit: {kind: "pool", denom: DENOM, amount: "1"}, time, lockDays: 0, now: NOW})).toBeUndefined();
        expect(exitUnlock({exit: {kind: "pool", denom: DENOM, amount: "1"}, time, lockDays: undefined, now: NOW})).toBeUndefined();
    });

    it("is unlocking until the lock has passed, then unlocked", () => {
        expect(exitUnlock({exit: {kind: "pool", denom: DENOM, amount: "700000"}, time, lockDays: 3, now: NOW}))
            .toEqual({state: "unlocking", date: new Date(NOW.getTime() + 2 * DAY), amount: "700000"});
        expect(exitUnlock({exit: {kind: "pool", denom: DENOM, amount: "700000"}, time, lockDays: 1, now: NOW}))
            .toEqual({state: "unlocked", date: NOW, amount: "700000"});
    });

    it("gives a program exit no amount, and no line while the signer has nothing pending in it", () => {
        const exit = {kind: "program", rewardId: "0007"} as const;
        expect(exitUnlock({exit, time, lockDays: 3, pending: [{unlockEpoch: 9}], now: NOW})).toEqual({state: "unlocking", date: new Date(NOW.getTime() + 2 * DAY)});
        expect(exitUnlock({exit, time, lockDays: 3, pending: [], now: NOW})).toBeUndefined();
        expect(exitUnlock({exit, time, lockDays: 1, pending: [], now: NOW})).toEqual({state: "unlocked", date: NOW});
    });
});
