// @vitest-environment node
// (next.config.ts resolves paths from import.meta.url, which jsdom does not give as a file URL)
import {afterEach, describe, it, expect, vi} from "vitest";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {join} from "node:path";

import buildNextConfig from "../../next.config";

// Called with a non-build phase: the build guard only fires for `next build`.
const nextConfig = buildNextConfig("phase-development-server");
import {isTestnetBuild, SITE_OG_IMAGE} from "./site-head";

// Vitest runs from the app's directory.
const OG_IMAGE_FILE = join(process.cwd(), "public/images/og-image.png");

describe("SITE_OG_IMAGE", () => {
    // Share previews are cached by image URL: an image swapped under an unchanged URL keeps
    // showing the old one on X, Telegram and the rest. The build must version it with the file's hash.
    it("gets the hash of the image file it serves as its version from next.config", () => {
        const hash = createHash("sha256").update(readFileSync(OG_IMAGE_FILE)).digest("hex").slice(0, 8);

        expect(nextConfig.env?.NEXT_PUBLIC_OG_IMAGE_VERSION).toBe(hash);
    });

    it("serves the image with the inlined version", () => {
        expect(SITE_OG_IMAGE.url).toBe(`/images/og-image.png?v=${process.env.NEXT_PUBLIC_OG_IMAGE_VERSION}`);
    });
});

describe("isTestnetBuild", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("is on for a testnet build only", () => {
        for (const [raw, want] of [["true", true], ["1", true], ["false", false], ["", false]] as const) {
            vi.stubEnv("NEXT_PUBLIC_CHAIN_IS_TESTNET", raw);
            expect(isTestnetBuild()).toBe(want);
        }
    });
});
