"use client";

import {useCallback, useEffect, useState} from "react";
import {useChain} from "@interchain-kit/react";
import {
    getChainName, NativeStakingData,
    getAddressNativeDelegatedBalance, getAddressNativeTotalRewards, getAddressUnbondingDelegationsSummary,
    getAnnualProvisions, getDistributionParams, getStakingParams, getStakingPool,
    calcNativeStakingApr, calcNativeStakingDailyDistribution, parseDurationSeconds,
    useAssets,
} from "@bze/bze-ui-kit";
import BigNumber from "bignumber.js";

export function useNativeStakingData() {
    const [isLoading, setIsLoading] = useState(true)
    const [stakingData, setStakingData] = useState<NativeStakingData|undefined>()
    const {address} = useChain(getChainName())
    const {nativeAsset, isLoading: isLoadingAssets} = useAssets()

    const load = useCallback(async () => {
        if (isLoadingAssets || !nativeAsset) {
            return;
        }

        try {
            const [
                annualProvisions,
                distrParams,
                stakingPool,
                stakingParams,
            ] = await Promise.all([
                getAnnualProvisions(),
                getDistributionParams(),
                getStakingPool(),
                getStakingParams(),
            ])

            const apr = calcNativeStakingApr(stakingPool, distrParams.community_tax, annualProvisions)
            const data: NativeStakingData = {
                averageApr: apr,
                unlockSeconds: parseDurationSeconds(stakingParams.unbonding_time as string) ?? undefined,
                totalStaked: {
                    amount: new BigNumber(stakingPool.bonded_tokens),
                    denom: nativeAsset.denom
                },
                minAmount: {
                    amount: new BigNumber(0),
                    denom: nativeAsset.denom
                },
                averageDailyDistribution: {
                    amount: calcNativeStakingDailyDistribution(distrParams.community_tax, annualProvisions),
                    denom: nativeAsset.denom
                },
            }

            if (address) {
                const [
                    delegations,
                    totalRewards,
                    unbonding
                ] = await Promise.all([
                    getAddressNativeDelegatedBalance(address),
                    getAddressNativeTotalRewards(address),
                    getAddressUnbondingDelegationsSummary(address)
                ])

                data.currentStaking = {
                    staked: delegations,
                    unbonding: unbonding,
                    pendingRewards: totalRewards,
                }
            }

            setStakingData(data)
        } catch (error) {
            console.error("Failed to load staking data:", error)
        } finally {
            setIsLoading(false)
        }
    }, [isLoadingAssets, nativeAsset, address])

    // Initial load when assets are ready
    useEffect(() => {
        if (!isLoadingAssets && nativeAsset) {
            // load() is also the reload the page calls, so it stays outside the effect; its setState runs after the awaits
            // eslint-disable-next-line react-hooks/set-state-in-effect
            load()
        }
    }, [isLoadingAssets, nativeAsset, load])

    return {
        isLoading,
        reload: load,
        stakingData,
    }
}
