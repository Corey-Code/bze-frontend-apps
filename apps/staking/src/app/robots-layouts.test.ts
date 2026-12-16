import {afterEach, describe, expect, it, vi} from "vitest";

// The unlisted pages' layouts stay out of search on both builds, never looser than the root layout.
const layouts = [
    ["guardian", () => import("./guardian/layout")],
    ["atomone-withdraw-address", () => import("./atomone-withdraw-address/layout")],
] as const;

afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
});

describe.each(layouts)("the %s layout's robots", (_name, load) => {
    it.each(["true", "false"])("are noindex, nofollow with NEXT_PUBLIC_CHAIN_IS_TESTNET=%s", async (testnet) => {
        vi.stubEnv("NEXT_PUBLIC_CHAIN_IS_TESTNET", testnet);
        vi.resetModules();

        expect((await load()).metadata.robots).toEqual({index: false, follow: false});
    });
});
