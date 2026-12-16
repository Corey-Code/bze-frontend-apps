'use client';

import {chakra} from '@chakra-ui/react';
import {Notice} from '@bze/bze-ui-kit';
import {sizeLine} from '@/lib/propose/composer-text';

/**
 * The size of the actions (composer and admin console), shown only when it matters: nothing while they are
 * small, a warning from 80 % of the DAO's byte limit, and the danger line once the bytes or, given the counts,
 * the actions are over the limit.
 */
export const SizeMeter = ({size, max, count, maxActions}: {size: number; max: number; count?: number; maxActions?: number}) => {
    const counted = count !== undefined && maxActions !== undefined;
    const line = sizeLine(size, max, counted ? count : 0, counted ? maxActions : 1);
    if (line.text === null) return null;
    if (line.level === 'near') {
        return (
            <div data-testid="size-meter" data-level="near">
                <Notice status="warning"><span data-testid="size-text">{line.text}</span></Notice>
            </div>
        );
    }
    return (
        <chakra.span fontSize="13px" fontWeight="500" lineHeight="1.5" color="hg.danger.text" role="alert" data-testid="size-meter" data-level="over">
            <span data-testid="size-text">{line.text}</span>
        </chakra.span>
    );
};
