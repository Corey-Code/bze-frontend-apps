import { describe, it, expect } from "vitest";
import { networkFeeText } from "./network_fee";

describe("networkFeeText", () => {
    it("labels a gas-table fee as a ceiling", () => {
        expect(networkFeeText({ amount: "0.0024", ticker: "BZE" })).toBe("up to 0.0024 BZE");
        expect(networkFeeText({ amount: "0.0024", ticker: "BZE", simulated: false })).toBe("up to 0.0024 BZE");
    });

    it("shows a simulated fee as the fee itself", () => {
        expect(networkFeeText({ amount: "0.00111", ticker: "BZE", simulated: true })).toBe("≈ 0.00111 BZE");
    });
});
