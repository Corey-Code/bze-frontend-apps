import {beforeEach, describe, expect, it, vi} from "vitest";
import type {Metadata} from "next";

import type {TokenHeadSource} from "@/lib/token-site/metadata";

// The pages themselves have their own tests; only their heads matter here.
vi.mock("@/components/token-site/activity/activity-page", () => ({ActivityPage: () => null}));
vi.mock("@/components/token-site/activity/tx-page", () => ({TxPage: () => null}));
vi.mock("@/components/token-site/activity/holder-page", () => ({HolderPage: () => null}));

let enabled = true;
vi.mock("@/lib/app-gate", () => ({isCommunitiesEnabled: () => enabled}));

const get = vi.fn<TokenHeadSource["get"]>();
vi.mock("@/lib/token-site/metadata", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/token-site/metadata")>()),
    restTokenHeadSource: (): TokenHeadSource => ({get}),
}));

import {generateMetadata as activityMetadata} from "./activity/page";
import {generateMetadata as txMetadata} from "./tx/page";
import {generateMetadata as holderMetadata} from "./holder/page";

const CTR = "factory/bze1owner/uctr";

type GenerateMetadata = (props: {searchParams: Promise<{denom?: string | string[]}>}) => Promise<Metadata>;

const routes: Array<{route: string; generate: GenerateMetadata; title: string}> = [
    {route: "/token/activity", generate: activityMetadata, title: "Activity · CoinTrunk (CTR) | BeeZee Communities"},
    {route: "/token/tx", generate: txMetadata, title: "Transaction · CoinTrunk (CTR) | BeeZee Communities"},
    {route: "/token/holder", generate: holderMetadata, title: "Holder · CoinTrunk (CTR) | BeeZee Communities"},
];

beforeEach(() => {
    enabled = true;
    get.mockReset().mockResolvedValue({name: "CoinTrunk", ticker: "CTR", description: ""});
});

describe.each(routes)("the $route tab title", ({generate, title}) => {
    it("names the page and its token", async () => {
        const metadata = await generate({searchParams: Promise.resolve({denom: CTR})});

        expect(metadata.title).toBe(title);
        expect(get).toHaveBeenCalledWith(CTR);
    });

    it("reads the first denom when the link repeats it", async () => {
        expect((await generate({searchParams: Promise.resolve({denom: [CTR, "factory/bze1other/uoth"]})})).title).toBe(title);
        expect(get).toHaveBeenCalledWith(CTR);
    });

    it("keeps the site-wide head on a hidden build, without asking the node", async () => {
        enabled = false;

        expect(await generate({searchParams: Promise.resolve({denom: CTR})})).toEqual({});
        expect(get).not.toHaveBeenCalled();
    });
});
