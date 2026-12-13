import {describe, expect, it} from "vitest";
import {burnAction, burnActionDone, isBurnedDenom} from "./burn-action";

describe("burnAction", () => {
    it("burns the native coin and factory tokens", () => {
        expect(burnAction("ubze")).toBe("Burn");
        expect(burnAction("factory/bze1creator/uhoney")).toBe("Burn");
        expect(isBurnedDenom("ubze")).toBe(true);
    });

    it("locks LP shares, IBC coins and any other kind", () => {
        expect(burnAction("ulp_ubze_uvdl")).toBe("Lock");
        expect(burnAction("ulp/1")).toBe("Lock");
        expect(burnAction("ibc/ABC")).toBe("Lock");
        expect(burnAction("unew")).toBe("Lock");
        expect(isBurnedDenom("ibc/ABC")).toBe(false);
    });

    it("takes the native denom when given", () => {
        expect(burnAction("utbz", "utbz")).toBe("Burn");
        expect(burnAction("ubze", "utbz")).toBe("Lock");
    });

    it("gives the past tense", () => {
        expect(burnActionDone("ubze")).toBe("Burned");
        expect(burnActionDone("factory/x/uhoney")).toBe("Burned");
        expect(burnActionDone("ulp_1")).toBe("Locked");
        expect(burnActionDone("ibc/ABC")).toBe("Locked");
    });
});
