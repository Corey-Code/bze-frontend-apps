import type {Metadata} from "next";

import {daoPageMetadata} from "@/lib/page-metadata";

export async function generateMetadata({params}: {params: Promise<{id: string}>}): Promise<Metadata> {
    const {id} = await params;
    return daoPageMetadata(id);
}

export default function DaoLayout({children}: {children: React.ReactNode}) {
    return children;
}
