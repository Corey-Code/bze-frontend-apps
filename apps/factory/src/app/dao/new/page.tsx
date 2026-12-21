"use client"

import React, { useCallback, useMemo, useRef, useState } from 'react'
import NextLink from 'next/link'
import { Button, HStack, Link, Text, VStack } from '@chakra-ui/react'
import { LuRefreshCw, LuSearchX } from 'react-icons/lu'
import {
    CREATE_DAO_STEPS,
    CreateDaoFlow,
    DaoVotersChoice,
    GradientText,
    HgCard,
    PageState,
    Shimmer,
    getDaoByAddress,
    getDaos,
    prettyAmount,
    uAmountToBigNumberAmount,
    useAssets,
    type Asset,
    type CreateDaoDraft,
    type CreateDaoLocked,
    type CreateDaoPanel,
    type CreateDaoPreset,
    type DaoCreated,
    type DenomReward,
} from '@bze/bze-ui-kit'
import { TokenDisc } from '@/components/ui/token-disc'
import { YourDaoPanel } from '@/components/dao-new/your-dao-panel'
import { createDaoNameSearch } from '@/lib/dao-name-search'
import { createBrowserScanDaos } from '@/lib/scan-daos'
import { DaoDone } from '@/components/dao-new/dao-done'
import { MemberDaoDone } from '@/components/dao-new/member-dao-done'
import { BlockerNote, FormFrame, FormPage, GuidedForm, Question, useGuidedSteps, useReturnTo, withReturn } from '@/components/guided'
import { clearDaoDraft, loadDaoDraft, saveDaoDraft } from '@/lib/dao-draft'
import { StakedTokenPicker } from '@/components/pickers/staked-token-picker'
import { useDaoParams } from '@/hooks/useDaoParams'
import { useDenomReward } from '@/hooks/useDenomReward'
import { useNavigationWithParams } from '@/hooks/useNavigation'
import { useStakingRewards } from '@/hooks/useStakingRewards'
import { compoundedNewHref } from '@/lib/denom-reward'
import { simpleRewardHref } from '@/lib/create-routes'
import { type DaoVoters, daoNewHref, leftOutLine, pickTokenElectorate, readDaoVoters, tokenRowState } from '@/lib/token-dao'
import { isFactoryToken } from '@/lib/tokens-directory'

function Frame({ children }: { children: React.ReactNode }) {
    return <FormFrame narrow><HgCard p="16px" data-testid="dao-new-state">{children}</HgCard></FormFrame>
}

// A member-list DAO: the Type step is skipped and the members are entered in the flow (the
// creator is the first one).
const MEMBERS_PRESET: CreateDaoPreset = { type: 'DAO_TYPE_STATIC_LIST' }
const MEMBERS_LOCKED: CreateDaoLocked = { type: true }

// The Admin step searches DAOs by name: BZE Scan's search, the chain's list when Scan is down.
const DAO_SEARCH = createDaoNameSearch({ getDaos, getDaoByAddress }, createBrowserScanDaos())

// From a token's link (`?denom=`) only the Token step shows, as the voters are its stakers.
const TOKEN_STEPS = ['token'] as const
const STAKER_STEPS = ['voters', 'token'] as const
const MEMBER_STEPS = ['voters'] as const
type StepKey = typeof STAKER_STEPS[number]
// The shared flow's steps after these questions (its Type step is answered here): one numbered list, "Step 1 of 7".
const FLOW_STEPS = CREATE_DAO_STEPS.filter(s => s !== 'type').length

const VOTER_TITLES: Record<DaoVoters, string> = { stakers: 'Stakers', members: 'A member list' }

const SUBTITLES: Record<DaoVoters | 'none', string> = {
    stakers: 'A DAO voted by the people who stake a token.',
    members: 'A DAO voted by a fixed list of members, one vote each.',
    none: 'A member list or the stakers of a token, with its own rules.',
}

function DaoNewContent() {
    const { denomParam, getQueryParam, navigate } = useNavigationWithParams()
    const returnTo = useReturnTo()
    const daoParams = useDaoParams()
    const { getAsset, isLoading: isAssetsLoading } = useAssets()
    const staking = useStakingRewards()

    // Who votes is the link's (`?denom=` or `?type=`); a choice overrides it until the link changes.
    const typeParam = getQueryParam('type') ?? ''
    const linkKey = `${denomParam ?? ''}|${typeParam}`
    const linkVoters = readDaoVoters({ get: getQueryParam })
    // A saved draft brings its own answer back (not before one was given).
    const [savedDraft, setSavedDraft] = useState<CreateDaoDraft | undefined>(loadDaoDraft)
    const draftVoters: DaoVoters | undefined = savedDraft && savedDraft.typeChosen !== false
        ? (savedDraft.type === 'DAO_TYPE_STAKE' ? 'stakers' : 'members')
        : undefined
    // When the link names no voters, the draft found on load counts as a choice made on this link: the DAO
    // being created clears the draft, and the kind (so the Done screen) must not go with it.
    const [choice, setChoice] = useState<{ link: string; voters: DaoVoters } | undefined>(
        () => !linkVoters && draftVoters ? { link: linkKey, voters: draftVoters } : undefined,
    )
    const voters = choice && choice.link === linkKey ? choice.voters : linkVoters ?? draftVoters

    // The token is the link's (`?denom=`); a pick in the picker overrides it until the link changes.
    // A member-list DAO has no token, whatever was picked before switching to it.
    const [pick, setPick] = useState<{ param: string; denom: string } | undefined>(undefined)
    const pickedDenom = pick && pick.param === (denomParam ?? '') ? pick.denom : (denomParam ?? '')
    const denom = voters === 'stakers' ? pickedDenom : ''
    const [done, setDone] = useState<DaoCreated | undefined>(undefined)

    // The draft is kept in this browser once the flow reports a change from what it started with; the DAO being
    // created forgets it. The flow's first report (what it started with) is not a change.
    const flowKey = voters === 'members' ? 'members' : denom
    const [hasDraft, setHasDraft] = useState(savedDraft !== undefined)
    const baseline = useRef<{ key: string; json: string } | undefined>(undefined)
    const onDraftChange = useCallback((d: CreateDaoDraft | undefined) => {
        if (!d) {
            clearDaoDraft()
            setSavedDraft(undefined)
            setHasDraft(false)
            baseline.current = undefined
            return
        }
        const json = JSON.stringify(d)
        if (baseline.current?.key !== flowKey) {
            baseline.current = { key: flowKey, json }
        } else if (baseline.current.json !== json) {
            saveDaoDraft(d)
            setSavedDraft(d)
            setHasDraft(true)
        }
    }, [flowKey])
    const [panel, setPanel] = useState<CreateDaoPanel | undefined>(undefined)

    const asset: Asset | undefined = denom ? getAsset(denom) : undefined
    const dr = useDenomReward(denom)
    const params = daoParams.status === 'ready' ? daoParams.params : undefined

    const electorate = useMemo(
        () => params && denom && !staking.isLoading && !staking.hasError && !dr.isLoading && !dr.hasError
            ? pickTokenElectorate({ denom, rewards: staking.rewards, denomReward: dr.denomReward, params })
            : undefined,
        [params, denom, staking.rewards, staking.isLoading, staking.hasError, dr.denomReward, dr.isLoading, dr.hasError],
    )
    const preset = useMemo(
        () => electorate ? { type: 'DAO_TYPE_STAKE' as const, electorate: electorate.electorate } : undefined,
        [electorate],
    )
    const locked = useMemo(() => ({ type: true, stakingDenom: denom }), [denom])

    const stepKeys: readonly StepKey[] = denomParam ? TOKEN_STEPS : voters === 'members' ? MEMBER_STEPS : STAKER_STEPS
    const steps = useGuidedSteps(stepKeys, { voters: Boolean(voters), token: Boolean(denom) })

    if (daoParams.status === 'loading' || (denomParam && isAssetsLoading)) {
        return <FormFrame><Shimmer h="256px" borderRadius="hg.lg" aria-busy="true" /></FormFrame>
    }
    if (daoParams.status === 'unsupported') {
        return (
            <Frame>
                <PageState kind="empty" title="DAOs are not available on this network yet" description="They arrive with the v8.3.0 upgrade of the BZE chain." />
            </Frame>
        )
    }
    if (daoParams.status === 'error') {
        return (
            <Frame>
                <PageState
                    kind="error"
                    title="Couldn't check whether this network supports DAOs"
                    description="The node may be down."
                    action={<Button variant="outline" onClick={daoParams.retry}><LuRefreshCw /> Retry</Button>}
                />
            </Frame>
        )
    }
    if (denom && (!asset || !isFactoryToken(asset))) {
        return (
            <Frame>
                <PageState
                    kind="not-found"
                    icon={<LuSearchX />}
                    title="We couldn't find this token."
                    description="Check the link, or pick a token from the list."
                    action={<Button variant="outline" onClick={() => navigate(withReturn(daoNewHref('stakers'), returnTo))}>Pick a token</Button>}
                />
            </Frame>
        )
    }

    if (done && voters === 'members') return <MemberDaoDone created={done} />
    if (done && asset) return <DaoDone asset={asset} created={done} />

    const stateOf = (a: Asset, row?: DenomReward) => {
        if (staking.isLoading || staking.hasError) return undefined
        const e = pickTokenElectorate({ denom: a.denom, rewards: staking.rewards, denomReward: row, params: daoParams.params })
        return tokenRowState(e, `${prettyAmount(uAmountToBigNumberAmount(e.totalStaked.toFixed(0), a.decimals))} ${a.ticker} staked`)
    }

    const chooseVoters = (v: DaoVoters) => {
        setChoice({ link: linkKey, voters: v })
        steps.close()
    }

    const choose = (a: Asset) => {
        setPick({ param: denomParam ?? '', denom: a.denom })
        steps.close()
    }

    const total = voters ? stepKeys.length + FLOW_STEPS : undefined
    const ticker = asset?.ticker ?? ''
    const back = returnTo

    // With Voters reopened the flow stays mounted, only hidden: picking the same answer again keeps
    // what was typed in it, and only another answer remounts it.
    const votersOpen = steps.state.voters === 'active'
    let flow: React.ReactNode = null
    if (voters === 'members') {
        flow = <CreateDaoFlow key="members" preset={MEMBERS_PRESET} locked={MEMBERS_LOCKED} onCreated={setDone} draft={savedDraft} onDraftChange={onDraftChange} stepsBefore={stepKeys.length} daoSearch={DAO_SEARCH} foldDone onPanel={setPanel} />
    } else if (voters === 'stakers' && denom && steps.state.token === 'done') {
        if (staking.hasError || dr.hasError) {
            flow = (
                <BlockerNote action={<Button size="xs" variant="ghost" color="hg.link" fontWeight="600" onClick={() => { staking.refresh(); void dr.refresh() }}><LuRefreshCw /> Retry</Button>}>
                    {`Couldn't load the rewards of ${ticker || 'this token'}. The node may be down.`}
                </BlockerNote>
            )
        } else if (!electorate || !preset) {
            flow = <Shimmer h="256px" borderRadius="hg.lg" aria-busy="true" data-testid="dao-new-loading" />
        } else if (!electorate.hasSources) {
            flow = (
                <BlockerNote>
                    <VStack align="start" gap="4px" data-testid="dao-new-no-source">
                        <Text>{`No reward of ${ticker} can vote yet: a DAO needs rewards with at least ${electorate.minLock} days of lock.`}</Text>
                        <Link asChild color="hg.link" fontWeight="600"><NextLink href={withReturn(compoundedNewHref(denom), back)}>{`Make ${ticker} stakable`}</NextLink></Link>
                        <Link asChild color="hg.link" fontWeight="600"><NextLink href={withReturn(simpleRewardHref({ staking: denom, lock: electorate.minLock }), back)}>{`Create a simple reward with at least ${electorate.minLock} days of lock`}</NextLink></Link>
                    </VStack>
                </BlockerNote>
            )
        } else {
            flow = (
                <>
                    {leftOutLine(electorate) && <Text fontSize="14px" color="fg.muted" data-testid="dao-new-voters">{leftOutLine(electorate)}</Text>}
                    <CreateDaoFlow key={denom} preset={preset} locked={locked} onCreated={setDone} draft={savedDraft} onDraftChange={onDraftChange} stepsBefore={stepKeys.length} daoSearch={DAO_SEARCH} foldDone onPanel={setPanel} />
                </>
            )
        }
    }

    return (
        <GuidedForm
            parent={returnTo ?? { href: '/', label: 'Create' }}
            crumb="DAO"
            title={<>Create a <GradientText>DAO</GradientText></>}
            subtitle={SUBTITLES[voters ?? 'none']}
            status={hasDraft && <Text as="span">Draft saved in this browser</Text>}
            aside={flow && panel ? (
                <YourDaoPanel
                    leading={[
                        ...(!denomParam && voters ? [{ label: 'Type', value: voters && VOTER_TITLES[voters] }] : []),
                        ...(asset ? [{ label: 'Token', value: `${asset.ticker} stakers` }] : []),
                    ]}
                    panel={panel}
                />
            ) : undefined}
        >
            {!denomParam && (
                <Question
                    title="Type"
                    question="Who votes in your DAO?"
                    {...steps.step('voters')}
                    total={total}
                    summary={voters && VOTER_TITLES[voters]}
                >
                    <DaoVotersChoice value={voters} onChange={chooseVoters} />
                </Question>
            )}
            {voters === 'stakers' && (
                <Question
                    title="Token"
                    question="Whose stakers will vote?"
                    {...steps.step('token')}
                    total={total}
                    summary={asset && (
                        <HStack gap="8px" data-testid="token-summary">
                            <TokenDisc logo={asset.logo} ticker={asset.ticker} size={24} />
                            <span>{`${asset.ticker} stakers`}</span>
                        </HStack>
                    )}
                >
                    <StakedTokenPicker mode="anyToken" includeLP={false} factoryOnly value={denom} onChange={choose} stateOf={stateOf} />
                </Question>
            )}
            {flow && (
                <VStack align="stretch" gap="12px" hidden={votersOpen} display={votersOpen ? 'none' : 'flex'} data-testid="dao-new-flow">
                    {flow}
                </VStack>
            )}
        </GuidedForm>
    )
}

export default function DaoNewPage() {
    return (
        <FormPage>
            <DaoNewContent />
        </FormPage>
    )
}
