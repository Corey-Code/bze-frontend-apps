import type {Metadata} from "next";

import {proposePageMetadata} from "@/lib/page-metadata";

export async function generateMetadata({params}: {params: Promise<{id: string}>}): Promise<Metadata> {
    const {id} = await params;
    return proposePageMetadata(id);
}

export default function ProposeLayout({children}: {children: React.ReactNode}) {
    return children;
}
