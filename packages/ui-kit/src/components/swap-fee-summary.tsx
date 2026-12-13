'use client'

import {Fragment, type ReactNode} from 'react';
import type {SwapFeeLine} from '../utils/swap_fee_summary';

export interface SwapFeeRowProps {
    label: string;
    children: ReactNode;
    /** Which fee the row shows. */
    feeKey: SwapFeeLine['key'];
}

export interface SwapFeeSummaryProps {
    lines: SwapFeeLine[];
    /** The app's own row, so each app keeps its styling. */
    renderRow: (props: SwapFeeRowProps) => ReactNode;
}

/** The swap's fees, one row per fee, each in the token it is really paid in (see `buildSwapFeeLines`). */
export const SwapFeeSummary = ({lines, renderRow}: SwapFeeSummaryProps) => (
    <>
        {lines.map((line) => (
            <Fragment key={line.key}>
                {renderRow({feeKey: line.key, label: line.label, children: line.text})}
            </Fragment>
        ))}
    </>
);
