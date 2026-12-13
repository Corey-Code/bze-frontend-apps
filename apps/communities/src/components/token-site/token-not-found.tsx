'use client';

import NextLink from "next/link";
import {NotFoundCard, PageContainer} from "@bze/bze-ui-kit";

import {TopNavBar} from "@/components/ui/navigation/navbar";

/**
 * An unknown denom on a token route (`/token`, `/token/activity`…): there is no token to brand the
 * site with, so it shows the app's own top bar, as on the directory, and the shared not found card.
 */
export function TokenNotFound() {
    return (
        <>
            <TopNavBar/>
            <PageContainer as="main" pt={{base: "48px", md: "80px"}} pb="80px">
                <NotFoundCard
                    title="Token not found"
                    description="We couldn't find one for this link. It may be on mainnet or testnet only."
                    actionLabel="Browse all tokens"
                    href="/"
                    linkAs={NextLink}
                />
            </PageContainer>
        </>
    );
}
