import {afterEach, describe, expect, it, vi} from "vitest";

// The layout's fonts and wallet providers are irrelevant to its metadata.
vi.mock("next/font/google", () => {
    const font = () => ({className: "", variable: ""});
    return {Inter: font, JetBrains_Mono: font};
});
vi.mock("./providers", () => ({Providers: ({children}: {children: React.ReactNode}) => children}));
vi.mock("@/components/under-construction/under-construction", () => ({UnderConstruction: () => null}));

import {metadata} from "./layout";

// Link previews cache the share image by URL, so the layout must serve the versioned one,
// never the bare /images/og-image.png.
const VERSIONED_SHARE_IMAGE = /^\/images\/og-image\.png\?v=[0-9a-f]{8}$/;

const imageUrls = (images: unknown): string[] =>
    (Array.isArray(images) ? images : [images]).map((image) =>
        typeof image === "string" || image instanceof URL ? String(image) : String((image as {url: string | URL}).url),
    );

describe("layout metadata", () => {
    it("serves the versioned share image to Open Graph", () => {
        const urls = imageUrls(metadata.openGraph?.images);

        expect(urls).not.toHaveLength(0);
        for (const url of urls) expect(url).toMatch(VERSIONED_SHARE_IMAGE);
    });

    it("serves the versioned share image to Twitter", () => {
        const urls = imageUrls(metadata.twitter?.images);

        expect(urls).not.toHaveLength(0);
        for (const url of urls) expect(url).toMatch(VERSIONED_SHARE_IMAGE);
    });
});

describe("layout robots", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.resetModules();
    });

    it("tells crawlers noindex, nofollow on a testnet build", async () => {
        vi.stubEnv("NEXT_PUBLIC_CHAIN_IS_TESTNET", "true");
        vi.resetModules();

        expect((await import("./layout")).metadata.robots).toEqual({index: false, follow: false});
    });

    it("sets no robots on a mainnet build", async () => {
        vi.stubEnv("NEXT_PUBLIC_CHAIN_IS_TESTNET", "false");
        vi.resetModules();

        expect((await import("./layout")).metadata.robots).toBeUndefined();
    });
});
