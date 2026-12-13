import type {Metadata} from "next";

import {HolderPage} from "@/components/token-site/activity/holder-page";
import {isCommunitiesEnabled} from "@/lib/app-gate";
import {restTokenHeadSource, tokenSubpageMetadata} from "@/lib/token-site/metadata";

// The tab names the page and its token, like the token page; a hidden build keeps the site-wide head.
export async function generateMetadata({searchParams}: {searchParams: Promise<{denom?: string | string[]}>}): Promise<Metadata> {
    if (!isCommunitiesEnabled()) {
        return {};
    }

    const {denom} = await searchParams;
    return tokenSubpageMetadata(
        "Holder",
        Array.isArray(denom) ? denom[0] : denom,
        restTokenHeadSource(process.env.NEXT_PUBLIC_REST_ENDPOINT ?? ""),
    );
}

export default function Page() {
    return <HolderPage/>;
}
