import type {Metadata} from "next";

import {proposalPageMetadata} from "@/lib/page-metadata";

export async function generateMetadata({params}: {params: Promise<{id: string}>}): Promise<Metadata> {
    const {id} = await params;
    return proposalPageMetadata(id);
}

export default function ProposalLayout({children}: {children: React.ReactNode}) {
    return children;
}
