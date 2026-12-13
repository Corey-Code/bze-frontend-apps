import {describe, expect, it, vi} from "vitest";
import type {Metadata} from "next";

// The root layout's fonts and wallet providers are irrelevant to its metadata.
vi.mock("next/font/google", () => {
    const font = () => ({className: "", variable: ""});
    return {Inter: font, JetBrains_Mono: font};
});
vi.mock("./providers", () => ({Providers: ({children}: {children: unknown}) => children}));

import {generateMetadata as daoMetadata} from "./dao/[id]/layout";
import {generateMetadata as proposeMetadata} from "./dao/[id]/propose/layout";
import {generateMetadata as adminMetadata} from "./dao/[id]/admin/layout";
import {generateMetadata as proposalMetadata} from "./proposal/[id]/layout";
import {metadata as rootMetadata} from "./layout";

type GenerateMetadata = (props: {params: Promise<{id: string}>}) => Promise<Metadata>;

const routes: Array<{route: string; generate: GenerateMetadata; id: string; title: string; url: string}> = [
    {route: "/dao/[id]", generate: daoMetadata, id: "5", title: "DAO #5 | BeeZee DAO", url: "/dao/5"},
    {route: "/proposal/[id]", generate: proposalMetadata, id: "12", title: "Proposal #12 | BeeZee DAO", url: "/proposal/12"},
    {route: "/dao/[id]/propose", generate: proposeMetadata, id: "5", title: "New proposal · DAO #5 | BeeZee DAO", url: "/dao/5/propose"},
    {route: "/dao/[id]/admin", generate: adminMetadata, id: "5", title: "Admin · DAO #5 | BeeZee DAO", url: "/dao/5/admin"},
];

describe.each(routes)("the $route tab title", ({generate, id, title, url}) => {
    const metadataFor = () => generate({params: Promise.resolve({id})});

    it("names the page by its id", async () => {
        expect((await metadataFor()).title).toBe(title);
    });

    it("gives link previews the same title and the page's own URL", async () => {
        const metadata = await metadataFor();

        expect(metadata.openGraph).toMatchObject({title, url});
        expect(metadata.twitter).toMatchObject({title});
    });

    it("keeps the site's preview description, name, card and share image", async () => {
        const metadata = await metadataFor();

        expect(metadata.openGraph).toMatchObject({
            type: "website",
            siteName: "BeeZee DAO",
            description: rootMetadata.openGraph?.description,
            images: rootMetadata.openGraph?.images,
        });
        expect(metadata.twitter).toMatchObject({
            card: "summary_large_image",
            description: rootMetadata.twitter?.description,
            images: rootMetadata.twitter?.images,
        });
        expect(metadata.openGraph?.images).toBeDefined();
        expect(metadata.twitter?.description).toBeTruthy();
    });
});

describe("the root tab title", () => {
    it("stays the DAOs list's", () => {
        expect(rootMetadata.title).toBe("DAOs | BeeZee DAO");
        expect(rootMetadata.openGraph).toMatchObject({title: "DAOs | BeeZee DAO", url: "/"});
        expect(rootMetadata.twitter).toMatchObject({title: "DAOs | BeeZee DAO"});
    });
});
