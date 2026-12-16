// @vitest-environment node
// (next.config.ts resolves paths from import.meta.url, which jsdom does not give as a file URL)
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";

import buildNextConfig from "../../next.config";

// Called with a non-build phase: the build guard only fires for `next build`.
const nextConfig = buildNextConfig("phase-development-server");
import {SHARE_IMAGE} from "./share-image";

// Vitest runs from the app's directory.
const OG_IMAGE_FILE = join(process.cwd(), "public/images/og-image.png");

describe("SHARE_IMAGE", () => {
    // Link previews are cached by image URL: an image swapped under an unchanged URL keeps showing
    // the old one on Discord, X and Telegram. The build must version the URL with the file's hash.
    it("gets the hash of the image file it serves as its version from next.config", () => {
        const hash = createHash("sha256").update(readFileSync(OG_IMAGE_FILE)).digest("hex").slice(0, 8);

        expect(nextConfig.env?.NEXT_PUBLIC_OG_IMAGE_VERSION).toBe(hash);
    });

    it("serves the image with the inlined version", () => {
        expect(SHARE_IMAGE.url).toBe(`/images/og-image.png?v=${process.env.NEXT_PUBLIC_OG_IMAGE_VERSION}`);
    });
});
