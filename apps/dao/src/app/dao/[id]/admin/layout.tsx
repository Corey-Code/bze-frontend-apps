import type {Metadata} from "next";

import {adminPageMetadata} from "@/lib/page-metadata";

export async function generateMetadata({params}: {params: Promise<{id: string}>}): Promise<Metadata> {
    const {id} = await params;
    return adminPageMetadata(id);
}

export default function AdminLayout({children}: {children: React.ReactNode}) {
    return children;
}
