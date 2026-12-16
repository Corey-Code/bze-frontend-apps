import {describe, expect, it} from "vitest";
import {browserStorage} from "./browser-storage";

describe("browserStorage", () => {
    it("is the browser's localStorage", () => {
        expect(browserStorage()).toBe(window.localStorage);
    });
});
