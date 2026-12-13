'use client';

import React from "react";
import type {Asset} from "@bze/bze-ui-kit";

import {type StakeTargets, stakeIntro} from "@/lib/token-site/stake";

import {TsSection} from "../kit";
import {FixedTermPrograms} from "./fixed-term-programs";
import {HoldersPool} from "./holders-pool";

interface StakeSectionProps extends StakeTargets {
    asset: Asset;
    onPoolKnown?: (hasPool: boolean) => void;
    onProgramsKnown?: (hasRunning: boolean) => void;
}

/**
 * "Stake your T" (Business Logic R5, R6), always on the page: the holders pool first, then the
 * fixed-term programs staking T when there are any. The intro follows what exists, which the
 * page learns from `onPoolKnown` / `onProgramsKnown` and passes back as `hasPool` / `hasPrograms`.
 */
export function StakeSection({asset, hasPool, hasPrograms, onPoolKnown, onProgramsKnown}: StakeSectionProps) {
    return (
        <TsSection
            id="stake"
            eyebrow="Stake"
            title={`Stake your ${asset.ticker}`}
            description={stakeIntro({hasPool, hasPrograms})}
        >
            <HoldersPool asset={asset} onPoolKnown={onPoolKnown}/>
            <FixedTermPrograms asset={asset} onProgramsKnown={onProgramsKnown}/>
        </TsSection>
    );
}
