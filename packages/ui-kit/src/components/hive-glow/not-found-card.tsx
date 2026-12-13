'use client';

import { Button } from '@chakra-ui/react';
import type { ElementType, ReactNode } from 'react';
import { LuArrowLeft, LuSearchX } from 'react-icons/lu';

import { hgVariant } from '../../theme/variants';
import { HgCard } from './cards';
import { PageState } from './status';

export interface NotFoundCardProps {
    /** "Pool not found", "Token not found"… */
    title: ReactNode;
    /** One sentence on why and where to go next. */
    description: ReactNode;
    /** The back button's label ("Browse all pools"). */
    actionLabel: ReactNode;
    /** Where the back button goes. */
    href: string;
    /** The router's link component (next/link); a plain anchor otherwise. */
    linkAs?: ElementType;
}

/**
 * What a detail page shows when its id (pool, market, DAO, proposal, token, coin) does not exist:
 * one card with the search icon, a title, one sentence and one back button. The same in every app.
 */
export const NotFoundCard = ({ title, description, actionLabel, href, linkAs }: NotFoundCardProps) => {
    const Anchor = linkAs ?? 'a';

    return (
        <HgCard data-testid="not-found-card">
            <PageState
                kind="not-found"
                icon={<LuSearchX data-testid="not-found-card-icon" />}
                title={title}
                description={description}
                action={(
                    <Button asChild variant={hgVariant('secondary')} size="lg">
                        <Anchor href={href} data-testid="not-found-card-action">
                            <LuArrowLeft />
                            {actionLabel}
                        </Anchor>
                    </Button>
                )}
            />
        </HgCard>
    );
};
