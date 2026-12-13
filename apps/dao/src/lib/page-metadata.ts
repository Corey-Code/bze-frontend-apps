import type {Metadata} from "next";

import {SHARE_IMAGE} from "@/lib/share-image";

export const SITE_NAME = "BeeZee DAO";
export const SITE_DESCRIPTION = "Browse, join and run DAOs on the BeeZee blockchain: follow proposals, vote and manage a DAO's treasury and members.";

/**
 * A page's title with the matching link preview. Next merges metadata one top-level key at a
 * time, so a page that sets its own Open Graph or Twitter title must repeat the rest of them.
 */
export const pageMetadata = (title: string, url: string): Metadata => ({
    title,
    openGraph: {
        type: "website",
        siteName: SITE_NAME,
        url,
        title,
        description: SITE_DESCRIPTION,
        images: [SHARE_IMAGE],
    },
    twitter: {
        card: "summary_large_image",
        title,
        description: SITE_DESCRIPTION,
        images: [SHARE_IMAGE.url],
    },
});

const path = (...parts: string[]) => "/" + parts.map(encodeURIComponent).join("/");

export const daoPageMetadata = (id: string): Metadata =>
    pageMetadata(`DAO #${id} | ${SITE_NAME}`, path("dao", id));

export const proposalPageMetadata = (id: string): Metadata =>
    pageMetadata(`Proposal #${id} | ${SITE_NAME}`, path("proposal", id));

export const proposePageMetadata = (id: string): Metadata =>
    pageMetadata(`New proposal · DAO #${id} | ${SITE_NAME}`, path("dao", id, "propose"));

export const adminPageMetadata = (id: string): Metadata =>
    pageMetadata(`Admin · DAO #${id} | ${SITE_NAME}`, path("dao", id, "admin"));
