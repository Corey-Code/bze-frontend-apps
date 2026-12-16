import type {Metadata} from "next";
import {appRobots} from "@bze/bze-ui-kit/server";

// Unlisted emergency page: no navigation entry, kept out of search engines.
export const metadata: Metadata = {
    title: "Guardian | BeeZee Staking",
    description: "Emergency actions for the x/guardian address.",
    robots: appRobots({index: false, follow: false}),
};

export default function GuardianLayout({children}: {children: React.ReactNode}) {
    return children;
}
