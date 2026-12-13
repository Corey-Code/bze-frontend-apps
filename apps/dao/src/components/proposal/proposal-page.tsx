'use client';

import {useState, type ReactNode} from 'react';
import NextLink from 'next/link';
import {Box, chakra, Flex} from '@chakra-ui/react';
import {LuArrowLeft, LuClock} from 'react-icons/lu';
import {useChain} from '@interchain-kit/react';
import {AppLink, daoFeeDestinationText, getChainName, getExplorerBaseURL, HeroGlow, NotFoundCard, PageContainer, PageState, Shimmer} from '@bze/bze-ui-kit';
import {PlainText} from '@/components/ui/plain-text';
import {useCoinFormat} from '@/components/dao/page/use-coin-format';
import {Unsupported} from '@/components/dao/unsupported';
import {useAsync} from '@/hooks/useAsync';
import {useNow} from '@/hooks/useNow';
import {useProposalPage} from '@/hooks/useProposalPage';
import {liveProposalDeps} from '@/lib/dao-chain';
import {DAO_FEATURES} from '@/lib/dao-actions';
import {daoTabHref} from '@/lib/dao-tabs';
import {shortAddress} from '@/lib/format';
import {daoIdsOf, describeMessages} from '@/lib/proposal-describe';
import {loadDaoRefs, loadMyVote, type ProposalDeps, type ProposalPageData} from '@/lib/proposal-loader';
import {loadStaleAccepts, RETRY_OFF, staleRetryText, type StaleAccept} from '@/lib/proposal-accept';
import {proposalFingerprint, settleKind} from '@/lib/proposal-actions';
import {findCreatedSubDaos, proposalSubDaos} from '@/lib/sub-dao-created';
import {deadlineOf, headerClock, pagePill} from '@/lib/proposal-view';
import {retryUntil} from '@/lib/proposal-timeline';
import {checkTreasury, treasuryWarnings} from '@/lib/treasury-check';
import {useProposalActions, type ProposalActions} from './actions-slot';
import {ProposalDialogs} from './dialogs';
import {StateArea} from './state-card';
import {TallyPanel} from './tally-panel';
import {MoneyPanel, TimelinePanel} from './timeline-money';
import {Card, Pill} from './ui';
import {useWeightFormat} from './use-weight-format';
import {VotesPanel} from './votes-panel';
import {actionEffects, WhatItDoes} from './what-it-does';
import {YourVoteCard} from './your-vote';

/** Opens the wallet drawer of the header (its wallet button, `data-wallet-trigger`): the page has no wallet modal of its own. */
const clickHeaderConnect = () => {
    document.querySelector<HTMLButtonElement>('[data-wallet-trigger]')?.click();
};

interface BodyProps {
    deps: ProposalDeps;
    data: ProposalPageData;
    wallet: string | null;
    nowMs: number;
    onRetryScan: () => void;
    refresh: () => Promise<'ok' | 'gone' | 'failed'>;
    /** Changes after every in-place refresh: the wallet's own reads and the votes list follow it. */
    version: number;
    /** Counts the 60 s polls that answered: the wallet's own vote and power are re-read with each. */
    polls: number;
    peek: () => ProposalPageData | null;
    onConnect: () => void;
}

/** "← <DAO name> · proposals", back to the DAO's Proposals tab. */
const BackLink = ({daoId, daoName}: {daoId: string; daoName: string | null}) => (
    <chakra.a asChild alignSelf="flex-start" display="inline-flex" alignItems="center" gap="6px" fontSize="14px" fontWeight="500" color="fg.muted" textDecoration="none" _hover={{color: 'fg'}} data-testid="proposal-back">
        <NextLink href={daoTabHref(daoId, 'proposals')}>
            <LuArrowLeft size={16} aria-hidden />
            {`${daoName ?? 'The DAO'} · proposals`}
        </NextLink>
    </chakra.a>
);

/**
 * A card's place: on a phone the two columns dissolve (`display: contents`) and `order` puts the cards in the
 * phone board's order (I3: Your vote, Tally, the actions, Summary, Timeline, Deposit, Votes); from md up each
 * column keeps its own order.
 */
const Slot = ({order, children}: {order: number; children: ReactNode}) => <Box order={{base: order, md: 0}} minW="0" _empty={{display: 'none'}}>{children}</Box>;

const Header = ({data, nowMs}: {data: ProposalPageData; nowMs: number}) => {
    const {model} = data;
    const pill = pagePill(model);
    const clock = headerClock(model, nowMs);
    const phoneClock = headerClock(model, nowMs, true);
    const proposerName = data.scanDetail?.proposer_label?.name;
    const proposer = proposerName
        ? <chakra.span fontWeight="600" color="hg.text.secondary" title={model.proposer}>{proposerName}</chakra.span>
        : <chakra.span fontFamily="mono" fontSize="13px" color="hg.text.secondary" title={model.proposer}>{shortAddress(model.proposer)}</chakra.span>;
    return (
        <Flex as="section" direction="column" gap={{base: '12px', md: '16px'}} data-testid="proposal-header">
            {model.daoId && <BackLink daoId={model.daoId} daoName={model.daoName} />}
            <Flex gap="8px" align="center" wrap="wrap" fontSize="12px">
                <chakra.span fontWeight="600" color="hg.text.faint" data-testid="proposal-number"><chakra.span srOnly>Proposal </chakra.span>{`#${model.id}`}</chakra.span>
                <Pill tone={pill.tone} live={pill.live}><span data-testid="proposal-status" data-status={pill.key}>{pill.label}</span></Pill>
                {model.expedited && <Pill tone="accent" testId="proposal-expedited">Expedited</Pill>}
                {model.archived && <Pill tone="neutral" testId="proposal-archived">Archived</Pill>}
            </Flex>
            <chakra.h1 m="0" fontSize={{base: '28px', md: '36px'}} lineHeight="1.15" fontWeight="800" letterSpacing="-0.02em" overflowWrap="anywhere" data-testid="proposal-heading">{model.title}</chakra.h1>
            {/* phone (I3): one line, the clock and the proposer */}
            <chakra.span display={{base: 'block', md: 'none'}} fontSize="13px" lineHeight="1.5" color="fg.muted" data-testid="proposal-meta-phone">
                {phoneClock && `${phoneClock} · `}by {proposer}
            </chakra.span>
            <Flex display={{base: 'none', md: 'flex'}} gap="6px 16px" align="center" wrap="wrap" fontSize="14px" color="fg.muted" data-testid="proposal-meta">
                {model.daoId && (
                    <span data-testid="proposal-dao">
                        {'In '}
                        <chakra.a asChild fontWeight="600" color="hg.link" textDecoration="none" _hover={{color: 'hg.link.hover'}}>
                            <NextLink href={daoTabHref(model.daoId, 'proposals')}>{model.daoName ?? `DAO ${model.daoId}`}</NextLink>
                        </chakra.a>
                    </span>
                )}
                <span data-testid="proposal-proposer">{'by '}{proposer}</span>
                {clock && <chakra.span display="inline-flex" gap="6px" alignItems="center" data-testid="proposal-ends"><LuClock size={14} aria-hidden />{clock}</chakra.span>}
                {model.daoId && <span data-testid="proposal-explorer"><AppLink app="explorer" href={`${getExplorerBaseURL()}/daos/${model.daoId}/proposals/${model.id}`}>Explorer</AppLink></span>}
            </Flex>
        </Flex>
    );
};

const Body = ({deps, data, wallet, nowMs, onRetryScan, refresh, version, polls, peek, onConnect}: BodyProps) => {
    const {model} = data;
    const coins = useCoinFormat();
    const formatWeight = useWeightFormat(data.weightDenom);
    // read for the actions and Your vote; re-read after every transaction, and in the background with every poll and
    // when a vote dialog opens, so an exit during the vote (the chain cuts the ballot) does not leave a stale weight
    const [voteOpens, setVoteOpens] = useState(0);
    const mine = useAsync(wallet ? `${model.id}:${wallet}:${model.status}:${version}` : null, () => loadMyVote(deps, model, wallet as string), polls + voteOpens);
    const dao = data.dao.ok ? data.dao.value : null;
    const actions = describeMessages(model.msgs, {daoAddress: dao?.address ?? null, before: model.config, formatCoin: coins.format, tickerOf: coins.ticker});
    // the DAOs the actions name by number (a SubDAO, a nominating DAO) are named from the chain; the DAO itself is already known
    const otherIds = daoIdsOf(actions).filter((id) => id !== model.daoId);
    const refs = useAsync(otherIds.length > 0 ? `${model.id}:${otherIds.join(',')}` : null, () => loadDaoRefs(deps, otherIds));
    const daoOf = (id: string) => (id === model.daoId ? {name: model.daoName ?? undefined, address: dao?.address} : refs.data?.[id]);
    // a failed accept whose nomination went out of date (1135): retrying would fail the same way (decision 6)
    const accepts = actions.flatMap((a) => (a.type === 'accept_admin' ? [a.daoId] : []));
    const nominations = deps.nominations;
    const staleRead = useAsync(
        nominations && model.status === 'EXECUTION_FAILED' && !model.archived && accepts.length > 0 ? `${model.id}:${model.status}:${version}:${accepts.join(',')}` : null,
        () => loadStaleAccepts({getDao: (daoId) => deps.chain.getDao(daoId), nominations: nominations!}, model.status, actions),
    );
    const staleAccepts: ReadonlyMap<string, StaleAccept> = staleRead.data ?? new Map();
    const firstStale = accepts.find((daoId) => staleAccepts.has(daoId));
    const noRetry = firstStale ? staleRetryText(daoOf(firstStale)?.name ?? 'the DAO', staleAccepts.get(firstStale)!) : '';
    const proposalActions = useProposalActions({deps, data, wallet, nowMs, mine, refresh, fingerprint: () => proposalFingerprint(peek()?.model), retryOff: noRetry ? RETRY_OFF : undefined, onVoteOpen: () => setVoteOpens((n) => n + 1)});
    const live: ProposalActions | null = DAO_FEATURES.proposalActions ? proposalActions : null;
    // what the actions take from the treasury, against what it holds now: read only when a settle, a retry or a vote-and-settle is next
    const kind = settleKind(model, nowMs);
    const settleNext = (kind !== null && kind !== 'expire') || !!live?.view.voteAndSettle;
    const readTreasury = deps.treasury;
    const treasuryAddress = readTreasury && dao?.address && model.msgs.length > 0 && settleNext ? dao.address : null;
    const treasury = useAsync(treasuryAddress ? `${model.id}:treasury:${treasuryAddress}:${model.status}:${version}` : null, () => readTreasury!(treasuryAddress!));
    const params = data.params.ok ? data.params.value : null;
    // a failed execution has the chain's deadline; before the first settle (early ones included) it is voting end + the execution window
    const retryIso = model.retryDeadline ?? retryUntil(model, params);
    const retryMs = retryIso ? new Date(retryIso).getTime() : NaN;
    const warnings = treasuryWarnings(
        checkTreasury({msgs: model.msgs, daoAddress: dao?.address ?? null, treasury: treasuryAddress && treasury.data && !treasury.error ? treasury.data : null, params, proposal: model}),
        coins.exact,
        deadlineOf(retryIso, new Date(nowMs)),
        // the chain refuses a retry from the deadline on
        Number.isFinite(retryMs) && nowMs >= retryMs,
    );
    const nameOf = (a: string) => (a === dao?.address ? dao.name : undefined);
    const memberCount = model.daoType === 'DAO_TYPE_STATIC_LIST' && dao ? dao.members.length : null;
    // the SubDAOs it creates: once they ran, their ids are read back to link them
    const subDaos = proposalSubDaos(model, actions);
    const lookup = deps.subDaos;
    const created = useAsync(
        subDaos?.state === 'executed' && lookup ? `${model.id}:created:${subDaos.txHash ?? ''}` : null,
        () => findCreatedSubDaos(lookup!, {parent: subDaos!.parent, names: subDaos!.names, txHash: subDaos!.txHash, since: subDaos!.since}),
    );
    // the creation fee, only for a proposal that creates a SubDAO (and only when the params carry it)
    const creationFee = subDaos && data.params.ok ? data.params.value.dao_creation_fee : undefined;
    const fee = creationFee && /[1-9]/.test(creationFee.amount)
        ? `${coins.format(creationFee)} from the treasury; it ${daoFeeDestinationText(data.params.ok ? data.params.value.dao_creation_fee_destination : '')}`
        : null;

    return (
        <Flex direction="column" gap={{base: '16px', md: '24px'}}>
            <Header data={data} nowMs={nowMs} />
            {data.scanFailed && (
                <Flex gap="10px" align="center" wrap="wrap" fontSize="13px" color="fg.muted" data-testid="scan-retry">
                    <span>How the settle went and the cleanup could not be loaded from BZE Scan.</span>
                    <chakra.button type="button" color="hg.link" fontWeight="600" cursor="pointer" onClick={onRetryScan}>Retry</chakra.button>
                </Flex>
            )}
            <Flex direction={{base: 'column', md: 'row'}} wrap={{md: 'wrap'}} gap={{base: '16px', md: '24px'}} align={{md: 'flex-start'}} data-testid="proposal-columns">
                <Flex display={{base: 'contents', md: 'flex'}} direction="column" gap="20px" flex={{md: '999 1 560px'}} minW="0" data-testid="proposal-main">
                    <Slot order={0}><StateArea actions={live} model={model} nowMs={nowMs} formatCoin={coins.format} noRetry={noRetry} treasuryWarnings={warnings} /></Slot>
                    {model.summary && (
                        <Slot order={4}>
                            <Card id="summary" title="Summary" testId="summary-panel">
                                <PlainText text={model.summary} testId="proposal-summary" color="hg.text.secondary" />
                            </Card>
                        </Slot>
                    )}
                    <Slot order={3}>
                        <WhatItDoes
                            actions={actions} raw={model.msgs} voting={model.status === 'VOTING'} status={model.status} formatCoin={coins.format} nameOf={nameOf} daoOf={daoOf} memberCount={memberCount}
                            executed={model.status === 'EXECUTED'} staleAccepts={staleAccepts}
                            subDaos={subDaos ? {state: subDaos.state, created: created.data, fee} : undefined}
                        />
                    </Slot>
                    <Slot order={2}><TallyPanel model={model} formatWeight={formatWeight} /></Slot>
                    <Slot order={7}><VotesPanel key={version} deps={deps} proposalId={model.id} daoType={model.daoType} formatWeight={formatWeight} /></Slot>
                </Flex>
                <Flex as="aside" display={{base: 'contents', md: 'flex'}} direction="column" gap="20px" flex={{md: '1 1 360px'}} minW="0" data-testid="proposal-aside">
                    {live && <Slot order={1}><YourVoteCard actions={live} model={model} mine={mine} formatWeight={formatWeight} onConnect={onConnect} /></Slot>}
                    <Slot order={5}><TimelinePanel data={data} nowMs={nowMs} proposerName={data.scanDetail?.proposer_label?.name ?? undefined} closeTimes={deps.closeTimes} /></Slot>
                    <Slot order={6}><MoneyPanel data={data} formatCoin={coins.format} /></Slot>
                </Flex>
            </Flex>
            {live && <ProposalDialogs actions={live} model={model} effects={actionEffects(actions, {formatCoin: coins.format, nameOf, daoOf})} mine={mine} formatWeight={formatWeight} formatCoin={coins.format} treasuryWarnings={warnings} nowMs={nowMs} />}
        </Flex>
    );
};

/** The page of one proposal (E2): header, then the main column (what next, summary, actions, tally, votes) and the aside (your vote, timeline, money). */
export const ProposalPage = ({id, deps = liveProposalDeps, onConnect = clickHeaderConnect}: {id: string; deps?: ProposalDeps; onConnect?: () => void}) => {
    const {address} = useChain(getChainName());
    const {load, data, reload, refresh, version, polls, peek} = useProposalPage(deps, id);
    const nowMs = useNow();
    const state = load.data;

    return (
        <Box position="relative" overflow="hidden">
            <HeroGlow strength="inner" h="420px" />
            <PageContainer position="relative" zIndex="1" pt={{base: '20px', md: '28px'}} pb={{base: '48px', md: '64px'}}>
                {load.loading && (
                    <Flex direction="column" gap="16px" aria-hidden data-testid="proposal-loading">
                        <Shimmer h="120px" borderRadius="16px" />
                        <Shimmer h="240px" borderRadius="16px" />
                    </Flex>
                )}
                {!load.loading && !!load.error && (
                    <PageState
                        kind="error"
                        title="This proposal did not load"
                        description="The chain or BZE Scan did not answer."
                        action={<chakra.button type="button" color="hg.link" fontWeight="600" cursor="pointer" onClick={reload}>Try again</chakra.button>}
                    />
                )}
                {state?.state === 'unsupported' && <Unsupported />}
                {state?.state === 'not-found' && (
                    <NotFoundCard
                        title="Proposal not found"
                        description="We couldn't find one for this link. It may be on mainnet or testnet only."
                        actionLabel="All DAOs"
                        href="/"
                        linkAs={NextLink}
                    />
                )}
                {data && <Body deps={deps} data={data} wallet={address ?? null} nowMs={nowMs} onRetryScan={reload} refresh={refresh} version={version} polls={polls} peek={peek} onConnect={onConnect} />}
            </PageContainer>
        </Box>
    );
};
