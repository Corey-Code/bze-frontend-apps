/**
 * What the token page knows about where T can be staked: whether it has a holders pool and
 * whether a reward program staking T is still running. Each is undefined until it has loaded.
 */
export interface StakeTargets {
    hasPool?: boolean;
    hasPrograms?: boolean;
}

/** "Stake T" in the hero and the phone bar: only once a holders pool or a running program is known. */
export function canStake({hasPool, hasPrograms}: StakeTargets): boolean {
    return hasPool === true || hasPrograms === true;
}

/**
 * The Stake section's intro, following what exists: the holders pool sentence with a pool, the
 * program one with programs only, and none without either (the empty state speaks) or while unknown.
 */
export function stakeIntro({hasPool, hasPrograms}: StakeTargets): string | undefined {
    if (hasPool === true) return "Stake in the holders pool to share every reward it pays out each day.";
    if (hasPool === false && hasPrograms === true) return "Stake in a reward program to earn its rewards.";
    return undefined;
}
