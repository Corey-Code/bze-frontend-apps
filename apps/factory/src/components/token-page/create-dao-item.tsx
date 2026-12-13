"use client"

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import NextLink from 'next/link'
import { Link, Text, VStack } from '@chakra-ui/react'
import {
    getDaoApp,
    prettyAmount,
    uAmountToBigNumberAmount,
    useDaoSourceUsage,
    type Dao,
    type DaoSourceUsageReader,
    type DenomReward,
} from '@bze/bze-ui-kit'
import { withReturn } from '@/components/guided/return-to'
import { daoPageHref } from '@/lib/dao-admin'
import type { DaoParamsState } from '@/hooks/useDaoParams'
import { compoundedNewHref } from '@/lib/denom-reward'
import { simpleRewardHref } from '@/lib/create-routes'
import { type StakingRewardLike, leftOutLine, nobodyStakesLine, pickTokenElectorate, tokenDaoHref, votersLine } from '@/lib/token-dao'
import { ActionItem, ItemLink, type GroupProps } from './action-group'

interface CreateDaoItemProps extends Pick<GroupProps, 'asset' | 'back'> {
    params: DaoParamsState & { retry: () => void };
    /** The token's staking rewards as the group already loaded them. */
    staking: { rewards: ReadonlyArray<StakingRewardLike>; isLoading: boolean; hasError: boolean };
    /** The token's compounded reward as the group already loaded it. */
    denomReward: { value?: DenomReward; isLoading: boolean; hasError: boolean };
    /** The DAO that is the token's admin, when it is one (BFE-387). */
    daoAdmin?: Pick<Dao, 'id' | 'name'>;
    /** Where the DAOs voting with a source are read from (BZE Scan through `/api/scan` by default). */
    daoUsageReader?: DaoSourceUsageReader;
}

type VotingDao = { id: string; name: string }

/** Reads the DAOs voting with one source and hands them up; renders nothing. */
function SourceUsage({ source, reader, onDaos }: { source: string; reader?: DaoSourceUsageReader; onDaos: (source: string, daos: VotingDao[]) => void }) {
    const { daos, loading } = useDaoSourceUsage(source, reader)
    useEffect(() => {
        if (!loading) onDaos(source, daos)
    }, [source, daos, loading, onDaos])
    return null
}

/** The staking sources of the token as BZE Scan names them: its simple rewards and its compounded reward. */
function tokenSources(denom: string, rewards: ReadonlyArray<StakingRewardLike>, denomReward?: DenomReward): string[] {
    const sources = rewards.filter(r => r.staking_denom === denom).map(r => `sr/${String(r.reward_id)}`)
    if (denomReward) sources.unshift(`dr/${denomReward.staking_denom}`)
    return sources
}

/**
 * "Create a DAO for <TICKER>" (BFE-388): a stake DAO voted by the token's stakers. For anyone. Hidden on
 * a node without x/dao and while the DAO params or the rewards load or failed.
 */
export function CreateDaoItem({ asset, back, params, staking, denomReward, daoAdmin, daoUsageReader }: CreateDaoItemProps) {
    const ticker = asset.ticker
    const ready = params.status === 'ready' ? params.params : undefined
    const electorate = useMemo(
        () => ready && !staking.isLoading && !staking.hasError && !denomReward.isLoading && !denomReward.hasError
            ? pickTokenElectorate({ denom: asset.denom, rewards: staking.rewards, denomReward: denomReward.value, params: ready })
            : undefined,
        [ready, asset.denom, staking.rewards, staking.isLoading, staking.hasError, denomReward.value, denomReward.isLoading, denomReward.hasError],
    )

    const sources = useMemo(
        () => tokenSources(asset.denom, staking.rewards, denomReward.value),
        [asset.denom, staking.rewards, denomReward.value],
    )
    const [usage, setUsage] = useState<Record<string, VotingDao[]>>({})
    const onDaos = useCallback((source: string, daos: VotingDao[]) => setUsage(prev => (prev[source] === daos ? prev : { ...prev, [source]: daos })), [])
    // One DAO can vote with several sources: listed once, in the order the sources come.
    const votingDaos = useMemo(() => {
        const seen = new Map<string, VotingDao>()
        for (const source of sources) for (const dao of usage[source] ?? []) if (!seen.has(dao.id)) seen.set(dao.id, dao)
        return [...seen.values()]
    }, [sources, usage])

    if (params.status === 'unsupported') return null
    // A failed check reads like loading: the row stays out (the rewards group has its own retries).
    if (params.status === 'loading' || params.status === 'error') return null
    if (!electorate) return null

    const stakedText = `${prettyAmount(uAmountToBigNumberAmount(electorate.totalStaked.toFixed(0), asset.decimals))} ${ticker}`

    if (!electorate.hasSources) {
        // The compounded item above already offers "Make <TICKER> stakable" when the token has no compounded reward.
        const stakableAbove = !denomReward.value
        const why = stakableAbove
            ? 'Make it stakable first (above).'
            : electorate.ineligible.length > 0
                ? `${electorate.ineligible.map(i => `${i.label}: ${i.reason}`).join('; ')}. A DAO needs rewards with at least ${electorate.minLock} days of lock.`
                : `A DAO is voted by the people who stake ${ticker}, in rewards with at least ${electorate.minLock} days of lock.`
        return (
            <ActionItem
                testId="create-dao-item"
                title={`Create a DAO for ${ticker}`}
                line={(
                    <VStack align="start" gap="4px">
                        <Text>{`No reward of ${ticker} can vote yet. ${why}`}</Text>
                        {!stakableAbove && <Link asChild color="hg.link" fontWeight="600"><NextLink href={withReturn(compoundedNewHref(asset.denom), back)}>{`Make ${ticker} stakable`}</NextLink></Link>}
                        <Link asChild color="hg.link" fontWeight="600"><NextLink href={withReturn(simpleRewardHref({ staking: asset.denom, lock: electorate.minLock }), back)}>{`Create a simple reward with at least ${electorate.minLock} days of lock`}</NextLink></Link>
                    </VStack>
                )}
            />
        )
    }

    return (
        <ActionItem
            testId="create-dao-item"
            title={`Create a DAO for ${ticker}`}
            line={(
                <VStack align="start" gap="2px">
                    {sources.map(source => <SourceUsage key={source} source={source} reader={daoUsageReader} onDaos={onDaos} />)}
                    {daoAdmin && <Text data-testid="create-dao-existing">{`This token is run by DAO ${daoAdmin.name}.`}</Text>}
                    {votingDaos.map(dao => (
                        <Text key={dao.id} data-testid="create-dao-voting">
                            {'Voted by its stakers: '}
                            <Link href={daoPageHref(getDaoApp().href, dao.id)} color="hg.link" fontWeight="600">{`DAO ${dao.name}`}</Link>
                        </Text>
                    ))}
                    <Text>{electorate.live ? `${votersLine(electorate)} · total staked ${stakedText}` : nobodyStakesLine(ticker)}</Text>
                    {leftOutLine(electorate) && <Text>{leftOutLine(electorate)}</Text>}
                </VStack>
            )}
            action={votingDaos.length > 0
                ? <ItemLink href={withReturn(tokenDaoHref(asset.denom), back)}>Create another DAO</ItemLink>
                : <ItemLink href={withReturn(tokenDaoHref(asset.denom), back)} primary>Create</ItemLink>}
        />
    )
}
