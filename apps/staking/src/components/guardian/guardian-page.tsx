'use client';

import {useCallback, useState, type ComponentType, type ReactNode} from 'react';
import NextLink from 'next/link';
import {Box, Button, chakra, Flex, Grid, Link} from '@chakra-ui/react';
import {useChain} from '@interchain-kit/react';
import {
    getChainId, getChainName, getChainNativeAssetDenom, HgCard, hgVariant, invalidateDisabledMessages, invalidateGuardianReads,
    invalidateHaltedDenoms, Notice, PageContainer, registeredMsgTypeUrls, useAssets,
} from '@bze/bze-ui-kit';
import type {EncodeObject} from '@bze/bzejs/types';
import {useGuardianData, type Loaded} from '@/hooks/useGuardianData';
import {guardianGate, type GuardianGate} from '@/lib/guardian/gate';
import type {DenomResolver} from '@/lib/governance/details';
import type {GuardianDeps, GuardianState} from '@/query/guardian';
import {InnerHero} from '@/components/ui/layout/inner-hero';
import {ConnectWallet} from '@/components/governance/connect-wallet';
import {invalidateOpenProposalsSummary} from '@/hooks/useOpenProposalsSummary';
import {ReviewCard} from './review-card';
import {GovUndoForm, type GovUndoContext} from './gov-undo-form';
import {
    BlockDenomForm, CloseChannelForm, DisableMessagesForm, HaltChainForm, HaltTradingDenomsForm, PauseAutomationForm,
    TightenRateLimitForm, type GuardianFormContext, type GuardianFormProps,
} from './forms';

// The x/guardian emergency page: no menu link, not indexed. It is a plain
// signing tool for the guardian wallet; the chain checks the signer of every
// message, so nothing here is a security boundary.

interface FormSpec {
    id: string;
    title: string;
    what: string;
    Form: ComponentType<GuardianFormProps>;
}

const GOV_UNDO = 'gov-undo';

const FORMS: FormSpec[] = [
    {id: 'close-channel', title: 'Close a channel', what: 'Stops every token transfer on a transfer channel, both ways. Transfers already in flight still settle.', Form: CloseChannelForm},
    {id: 'block-denom', title: 'Block a token', what: 'Stops every IBC transfer of a token, both ways, on every channel.', Form: BlockDenomForm},
    {id: 'tighten-rate-limit', title: 'Tighten a rate limit', what: 'Lowers the daily send and receive quotas of an existing IBC rate limit. It can never raise them.', Form: TightenRateLimitForm},
    {id: 'halt-trading', title: 'Halt trading of tokens', what: 'No new orders, swaps, pools or liquidity with these tokens on the DEX. Cancelling orders and removing liquidity keep working.', Form: HaltTradingDenomsForm},
    {id: 'pause-automation', title: 'Pause fee conversion and burning', what: "Stops the protocol's own fund movements: the fee collector's conversions and the burner's periodic burn.", Form: PauseAutomationForm},
    {id: 'disable-messages', title: 'Disable message types', what: 'The chain refuses every message of these types, sent in a transaction or by another module.', Form: DisableMessagesForm},
    {id: 'halt-chain', title: 'Halt the chain', what: 'Last resort: every node stops at the next block. No message can undo it.', Form: HaltChainForm},
];

function Row({label, children}: {label: string; children: ReactNode}) {
    return (
        <>
            <chakra.dt color="hg.text.secondary" fontSize="14px">{label}</chakra.dt>
            <chakra.dd m="0" fontSize="14px" fontFamily="mono" wordBreak="break-all">{children}</chakra.dd>
        </>
    );
}

function GateNotice({gate, onRefresh}: {gate: GuardianGate; onRefresh: () => void}) {
    // A guardian rotated by governance must not stay locked out until a reload.
    const refresh = <Button mt="8px" size="sm" variant={hgVariant('secondary')} onClick={onRefresh}>Read the guardian again</Button>;
    switch (gate.kind) {
        case 'unknown':
            return (
                <Notice status="warning" title="Could not read the guardian address.">
                    {`${gate.error}. The forms stay usable: the chain refuses a wallet that is not the guardian.`}
                </Notice>
            );
        case 'mismatch':
            return (
                <Notice status="danger" title="This wallet is not the guardian.">
                    <chakra.span display="block">Connect the guardian wallet to use the forms.</chakra.span>
                    {refresh}
                </Notice>
            );
        case 'none':
            return (
                <Notice status="danger" title="No guardian is set.">
                    <chakra.span display="block">Governance has not named a guardian, so only a governance proposal can send these messages.</chakra.span>
                    {refresh}
                </Notice>
            );
        case 'match':
            return <Notice status="success">The connected wallet is the guardian.</Notice>;
        default:
            return null;
    }
}

function guardianText(params: ReturnType<typeof useGuardianData>['params']): string {
    switch (params.status) {
        case 'loading':
            return 'Loading…';
        case 'failed':
            return 'Could not be read';
        case 'ok':
            return params.guardian || 'None set';
    }
}

function StateList({items, empty}: {items: string[]; empty: string}) {
    if (items.length === 0) return <chakra.span color="fg.muted" fontFamily="body">{empty}</chakra.span>;
    return <>{items.map((i) => <chakra.span key={i} display="block">{i}</chakra.span>)}</>;
}

function StatePanel({state, rateLimits}: {state: Loaded<GuardianState>; rateLimits: ReturnType<typeof useGuardianData>['rateLimits']}) {
    return (
        <HgCard px="18px" py="16px" data-testid="guardian-state">
            <chakra.h2 m="0 0 4px" fontSize="18px" fontWeight="700">Current state</chakra.h2>
            <chakra.p m="0 0 12px" fontSize="12px" color="hg.text.faint">
                A list that could not be read shows as empty, and answers are kept for up to a minute (refreshed after each action here).
            </chakra.p>
            {state.status === 'loading' && <chakra.p m="0" color="fg.muted">Loading…</chakra.p>}
            {state.status === 'failed' && <chakra.p m="0" color="hg.warning.text">{`Could not read the state: ${state.error}`}</chakra.p>}
            {state.status === 'ok' && (
                <Grid as="dl" templateColumns={{base: '1fr', md: '220px 1fr'}} columnGap="16px" rowGap="10px" m="0">
                    <Row label="Blocked tokens (IBC)"><StateList items={state.value.blockedDenoms} empty="None" /></Row>
                    <Row label="Closed channels"><StateList items={state.value.closedChannels} empty="None" /></Row>
                    <Row label="Fee conversion and burning">{state.value.automationPaused ? 'Paused' : 'Running'}</Row>
                    <Row label="Disabled message types"><StateList items={state.value.disabledMessages} empty="None" /></Row>
                    <Row label="Halted on the DEX"><StateList items={state.value.haltedDenoms} empty="None" /></Row>
                </Grid>
            )}
            <chakra.h3 m="16px 0 6px" fontSize="15px" fontWeight="700">IBC rate limits</chakra.h3>
            {rateLimits.status === 'loading' && <chakra.p m="0" color="fg.muted">Loading…</chakra.p>}
            {rateLimits.status === 'failed' && <chakra.p m="0" color="hg.warning.text">{`Could not read the rate limits: ${rateLimits.error}`}</chakra.p>}
            {rateLimits.status === 'ok' && (rateLimits.value.length === 0
                ? <chakra.p m="0" color="fg.muted">None</chakra.p>
                : rateLimits.value.map((l) => (
                    <chakra.p key={`${l.channelId}|${l.denom}`} m="0 0 4px" fontSize="14px" fontFamily="mono" wordBreak="break-all">
                        {`${l.denom} on ${l.channelId}: ${l.maxPercentSend}% out / ${l.maxPercentRecv}% in per ${l.durationHours} h`}
                    </chakra.p>
                )))}
        </HgCard>
    );
}

export function GuardianPage({deps}: {deps: GuardianDeps}) {
    const {address} = useChain(getChainName());
    const data = useGuardianData(deps);
    const {assets, getAsset} = useAssets();
    const [pending, setPending] = useState<{formId: string; msg: EncodeObject; warnings: string[]; seq: number} | null>(null);
    // a new review card for every review, so a card never keeps an earlier outcome (a cleared one unmounts anyway)
    const review = (formId: string) => (msg: EncodeObject, warnings: string[]) => setPending((p) => ({formId, msg, warnings, seq: (p?.seq ?? 0) + 1}));
    const edit = (formId: string) => () => setPending((p) => (p?.formId === formId ? null : p));

    const gate = guardianGate(data.params, address);
    const resolve: DenomResolver = useCallback((denom: string) => {
        const asset = getAsset(denom);
        return asset ? {ticker: asset.ticker, decimals: asset.decimals} : undefined;
    }, [getAsset]);

    const nativeDenom = getChainNativeAssetDenom();
    const native = getAsset(nativeDenom);

    const ctx: GuardianFormContext = {
        signer: address ?? '',
        disabled: !gate.formsEnabled,
        state: data.state,
        rateLimits: data.rateLimits,
        channels: data.channels,
        tokens: assets.map((a) => ({denom: a.denom, ticker: a.ticker})).sort((a, b) => a.ticker.localeCompare(b.ticker)),
        chainId: getChainId(),
        nativeDenom,
        knownTypeUrls: registeredMsgTypeUrls(),
    };

    const govCtx: GovUndoContext = {
        proposer: address ?? '',
        state: data.state,
        rateLimits: data.rateLimits,
        govParams: data.govParams,
        govAuthority: data.govAuthority,
        nativeDenom,
        unit: {denom: nativeDenom, decimals: native?.decimals ?? 6, ticker: native?.ticker ?? 'BZE'},
    };

    const onDone = () => {
        invalidateGuardianReads();
        invalidateDisabledMessages();
        invalidateHaltedDenoms();
        data.reload();
    };

    const onProposalDone = () => {
        // the open proposals (nav badge, dashboard banner) gain this one
        invalidateOpenProposalsSummary();
    };

    return (
        <>
            <InnerHero title="Guardian" subtitle="Emergency actions for the x/guardian address. Each one stops something at once; only governance can undo it." />
            <PageContainer py={{base: '24px', md: '32px'}}>
                <Flex direction="column" gap="20px">
                    <HgCard px="18px" py="16px" data-testid="guardian-header">
                        <Grid as="dl" templateColumns={{base: '1fr', md: '220px 1fr'}} columnGap="16px" rowGap="10px" m="0 0 12px">
                            <Row label="Guardian (x/guardian params)">{guardianText(data.params)}</Row>
                            <Row label="Connected wallet">{address ?? 'Not connected'}</Row>
                        </Grid>
                        {address ? <GateNotice gate={gate} onRefresh={data.reload} /> : <Box maxW="320px"><ConnectWallet /></Box>}
                    </HgCard>

                    <StatePanel state={data.state} rateLimits={data.rateLimits} />

                    <Notice status="info">
                        {'Unblocking a token, reopening a channel, resuming the automation, lifting a DEX halt and re-enabling messages are governance-only: '}
                        {'propose them at the bottom of this page, then '}
                        <Link asChild color="hg.link" fontWeight="600"><NextLink href="/governance">vote in the proposals</NextLink></Link>
                        .
                    </Notice>

                    {FORMS.map(({id, title, what, Form}) => (
                        <HgCard key={id} px="18px" py="16px" data-testid={`guardian-form-${id}`} aria-labelledby={`guardian-${id}-title`} role="region">
                            <chakra.h2 id={`guardian-${id}-title`} m="0 0 4px" fontSize="18px" fontWeight="700">{title}</chakra.h2>
                            <chakra.p m="0 0 12px" fontSize="14px" color="fg.muted">{what}</chakra.p>
                            <Form
                                ctx={ctx}
                                onReview={review(id)}
                                onEdit={edit(id)}
                            />
                            {pending?.formId === id && gate.formsEnabled && (
                                <ReviewCard key={pending.seq} msg={pending.msg} warnings={pending.warnings} resolve={resolve} onCancel={() => setPending(null)} onDone={onDone} />
                            )}
                        </HgCard>
                    ))}

                    <HgCard px="18px" py="16px" data-testid={`guardian-form-${GOV_UNDO}`} aria-labelledby="guardian-gov-undo-title" role="region">
                        <chakra.h2 id="guardian-gov-undo-title" m="0 0 4px" fontSize="18px" fontWeight="700">Propose undo via governance</chakra.h2>
                        <chakra.p m="0 0 12px" fontSize="14px" color="fg.muted">
                            One governance proposal that lifts what the guardian switched off, run by the governance module if the vote passes. Any wallet can submit it, not only the guardian.
                        </chakra.p>
                        {!address && <Box maxW="320px" mb="10px"><ConnectWallet /></Box>}
                        <GovUndoForm ctx={govCtx} onReview={review(GOV_UNDO)} onEdit={edit(GOV_UNDO)} />
                        {pending?.formId === GOV_UNDO && address && (
                            <ReviewCard key={pending.seq} msg={pending.msg} warnings={pending.warnings} resolve={resolve} onCancel={() => setPending(null)} onDone={onProposalDone} />
                        )}
                    </HgCard>
                </Flex>
            </PageContainer>
        </>
    );
}
