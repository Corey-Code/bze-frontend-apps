import BigNumber from "bignumber.js";

/**
 * Smallest pending reward, in whole BZE, worth claiming. A reward must be
 * strictly above it: exactly 0.0001 BZE is not claimable.
 */
export const MIN_CLAIMABLE_REWARD = 0.0001;

/** Whether one validator's pending reward (in whole BZE, not uamount) can be claimed. */
export function isClaimableReward(humanAmount: BigNumber.Value): boolean {
    return new BigNumber(humanAmount).gt(MIN_CLAIMABLE_REWARD);
}
