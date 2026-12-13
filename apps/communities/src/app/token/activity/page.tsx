import type {Metadata} from "next";

import {ActivityPage} from "@/components/token-site/activity/activity-page";
import {isCommunitiesEnabled} from "@/lib/app-gate";
import {restTokenHeadSource, tokenPageMetadata} from "@/lib/token-site/metadata";

const one = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value) ?? "";

// The token page's head with the page's name before the token's; a hidden build keeps the site-wide head.
export async function generateMetadata({searchParams}: {searchParams: Promise<{denom?: string | string[]}>}): Promise<Metadata> {
    if (!isCommunitiesEnabled()) {
        return {};
    }

    const {denom} = await searchParams;
    const first = one(denom);
    return tokenPageMetadata(
        first || undefined,
        restTokenHeadSource(process.env.NEXT_PUBLIC_REST_ENDPOINT ?? ""),
        {title: "Activity", path: `/token/activity?${new URLSearchParams({denom: first})}`},
    );
}

export default function Page() {
    return <ActivityPage/>;
}
