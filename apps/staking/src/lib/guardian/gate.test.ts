import {describe, expect, it} from "vitest";
import {guardianGate} from "./gate";

const GUARDIAN = "bze1guardian";

describe("guardianGate", () => {
    it("needs a wallet before anything can be signed", () => {
        expect(guardianGate({status: "ok", guardian: GUARDIAN}, undefined)).toEqual({kind: "no-wallet", formsEnabled: false});
    });

    it("keeps the forms usable while loading and when the params query failed", () => {
        expect(guardianGate({status: "loading"}, GUARDIAN).formsEnabled).toBe(true);
        expect(guardianGate({status: "failed", error: "HTTP 501"}, "bze1someone")).toEqual({kind: "unknown", formsEnabled: true, error: "HTTP 501"});
    });

    it("enables the guardian, case-insensitively", () => {
        expect(guardianGate({status: "ok", guardian: GUARDIAN}, GUARDIAN)).toEqual({kind: "match", formsEnabled: true});
        expect(guardianGate({status: "ok", guardian: GUARDIAN.toUpperCase()}, GUARDIAN).formsEnabled).toBe(true);
    });

    it("locks the forms only on a confirmed mismatch or when no guardian is set", () => {
        expect(guardianGate({status: "ok", guardian: GUARDIAN}, "bze1someone")).toEqual({kind: "mismatch", formsEnabled: false, guardian: GUARDIAN});
        expect(guardianGate({status: "ok", guardian: ""}, GUARDIAN)).toEqual({kind: "none", formsEnabled: false});
    });
});
