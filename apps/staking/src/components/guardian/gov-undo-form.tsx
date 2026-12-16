'use client';

import {useState, type ReactNode} from 'react';
import {Box, chakra, Flex, Input, Textarea} from '@chakra-ui/react';
import {Notice, type GovParams} from '@bze/bze-ui-kit';
import type {EncodeObject} from '@bze/bzejs/types';
import type {Loaded} from '@/hooks/useGuardianData';
import type {GuardianState, RateLimitQuota} from '@/query/guardian';
import {
    buildGovProposal, buildUndoMessages, defaultSummary, depositRules, EMPTY_SELECTION, fromMicro, fullDeposit, keepInEffect,
    rateLimitKey, requiredInitialDeposit, type DepositUnit, type UndoSelection,
} from '@/lib/guardian/undo';
import {Actions, Label} from './forms';

// The proposal that undoes what the guardian switched off. Any connected wallet
// may submit it; it offers only what the page's state says is in effect, and
// the gov module account signs every message in it.

export interface GovUndoContext {
    /** The connected wallet ("" when none). */
    proposer: string;
    state: Loaded<GuardianState>;
    rateLimits: Loaded<RateLimitQuota[]>;
    govParams: Loaded<GovParams>;
    govAuthority: Loaded<string>;
    nativeDenom: string;
    unit: DepositUnit;
}

export interface GovUndoFormProps {
    ctx: GovUndoContext;
    onReview: (msg: EncodeObject, warnings: string[]) => void;
    /** An input changed: a review built from the old inputs is no longer valid. */
    onEdit: () => void;
}

export const DEFAULT_TITLE = 'Undo guardian emergency actions';

const EMPTY_STATE: GuardianState = {blockedDenoms: [], closedChannels: [], automationPaused: false, disabledMessages: [], haltedDenoms: []};

const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

function Check({label, checked, onChange, disabled}: {label: string; checked: boolean; onChange: () => void; disabled: boolean}) {
    return (
        <chakra.label display="flex" gap="8px" alignItems="center" py="3px" fontSize="14px" cursor={disabled ? 'default' : 'pointer'}>
            <input type="checkbox" checked={checked} onChange={onChange} disabled={disabled} />
            <chakra.span fontFamily="mono" wordBreak="break-all">{label}</chakra.span>
        </chakra.label>
    );
}

function Group({title, children}: {title: string; children: ReactNode}) {
    return (
        <Box role="group" aria-label={title} mt="10px">
            <Label>{title}</Label>
            {children}
        </Box>
    );
}

export function GovUndoForm({ctx, onReview, onEdit}: GovUndoFormProps) {
    const [picked, setPicked] = useState<UndoSelection>(EMPTY_SELECTION);
    // typed quotas per rate limit; a limit starts from its current quotas
    const [quotas, setQuotas] = useState<Record<string, {send: string; recv: string}>>({});
    const [title, setTitle] = useState(DEFAULT_TITLE);
    // null: follows the selection until the proposer writes their own
    const [summary, setSummary] = useState<string | null>(null);
    const [metadata, setMetadata] = useState('');
    const [deposit, setDeposit] = useState<string | null>(null);
    const [expedited, setExpedited] = useState(false);
    const [error, setError] = useState('');

    const disabled = !ctx.proposer;
    const state = ctx.state.status === 'ok' ? ctx.state.value : EMPTY_STATE;
    const limits = ctx.rateLimits.status === 'ok' ? ctx.rateLimits.value : [];
    const rules = ctx.govParams.status === 'ok' ? depositRules(ctx.govParams.value, ctx.nativeDenom) : undefined;
    const {decimals, ticker} = ctx.unit;

    const quotaOf = (l: RateLimitQuota) => quotas[rateLimitKey(l)] ?? {send: l.maxPercentSend, recv: l.maxPercentRecv};
    // what is ticked and still in effect, with the typed quotas
    const selection: UndoSelection = keepInEffect({
        ...picked,
        rateLimits: picked.rateLimits.map((l) => {
            const current = limits.find((c) => rateLimitKey(c) === rateLimitKey(l));
            return {...l, ...(current ? quotaOf(current) : {})};
        }),
    }, state, limits);
    const summaryText = summary ?? defaultSummary(selection);
    const depositText = deposit ?? (rules ? fromMicro(fullDeposit(rules, expedited), decimals) : '');

    const change = <T,>(set: (v: T) => void) => (v: T) => {
        setError('');
        onEdit();
        set(v);
    };
    const pick = change(setPicked);
    const tickLimit = (l: RateLimitQuota) => {
        const key = rateLimitKey(l);
        const on = picked.rateLimits.some((p) => rateLimitKey(p) === key);
        pick({
            ...picked,
            rateLimits: on ? picked.rateLimits.filter((p) => rateLimitKey(p) !== key) : [...picked.rateLimits, {denom: l.denom, channelId: l.channelId, send: '', recv: ''}],
        });
    };
    const setQuota = (l: RateLimitQuota, side: 'send' | 'recv') => change((v: string) => setQuotas((q) => ({...q, [rateLimitKey(l)]: {...quotaOf(l), [side]: v}})));

    const review = () => {
        const authority = ctx.govAuthority.status === 'ok' ? ctx.govAuthority.value : '';
        const msgs = buildUndoMessages(authority, selection, state, limits);
        if (!msgs.ok) {
            setError(msgs.error);
            return;
        }
        const built = buildGovProposal(ctx.proposer, msgs.msgs, {title, summary: summaryText, metadata, deposit: depositText, expedited}, ctx.unit, rules);
        if (!built.ok) {
            setError(built.error);
            return;
        }
        setError('');
        onReview(built.msg, [...msgs.warnings, ...built.warnings]);
    };

    const nothing = state.disabledMessages.length + state.blockedDenoms.length + state.closedChannels.length + state.haltedDenoms.length + limits.length === 0 && !state.automationPaused;

    return (
        <>
            {ctx.state.status === 'failed' && <Notice status="warning">{`Could not read the guardian's state (${ctx.state.error}): nothing to offer.`}</Notice>}
            {ctx.state.status === 'loading' && <chakra.p m="0" fontSize="14px" color="fg.muted">Loading the state…</chakra.p>}
            {ctx.govAuthority.status === 'failed' && (
                <Notice status="warning">{`Could not read the governance module address (${ctx.govAuthority.error}). Read the state again before submitting.`}</Notice>
            )}
            {ctx.state.status === 'ok' && nothing && ctx.rateLimits.status !== 'loading' && (
                <chakra.p m="0" fontSize="14px" color="fg.muted">Nothing to undo: the guardian has switched nothing off.</chakra.p>
            )}

            {state.disabledMessages.length > 0 && (
                <Group title="Re-enable message types">
                    {state.disabledMessages.map((u) => (
                        <Check key={u} label={u} checked={picked.enableMessages.includes(u)} disabled={disabled} onChange={() => pick({...picked, enableMessages: toggle(picked.enableMessages, u)})} />
                    ))}
                </Group>
            )}
            {state.blockedDenoms.length > 0 && (
                <Group title="Unblock tokens for IBC">
                    {state.blockedDenoms.map((d) => (
                        <Check key={d} label={d} checked={picked.unblockDenoms.includes(d)} disabled={disabled} onChange={() => pick({...picked, unblockDenoms: toggle(picked.unblockDenoms, d)})} />
                    ))}
                </Group>
            )}
            {state.closedChannels.length > 0 && (
                <Group title="Reopen channels">
                    {state.closedChannels.map((c) => (
                        <Check key={c} label={c} checked={picked.reopenChannels.includes(c)} disabled={disabled} onChange={() => pick({...picked, reopenChannels: toggle(picked.reopenChannels, c)})} />
                    ))}
                </Group>
            )}
            {state.automationPaused && (
                <Group title="Fee conversion and burning (paused)">
                    <Check label="Resume the automation" checked={picked.resumeAutomation} disabled={disabled} onChange={() => pick({...picked, resumeAutomation: !picked.resumeAutomation})} />
                </Group>
            )}
            {state.haltedDenoms.length > 0 && (
                <Group title="Resume trading on the DEX">
                    {state.haltedDenoms.map((d) => (
                        <Check key={d} label={d} checked={picked.unhaltDenoms.includes(d)} disabled={disabled} onChange={() => pick({...picked, unhaltDenoms: toggle(picked.unhaltDenoms, d)})} />
                    ))}
                </Group>
            )}
            {ctx.rateLimits.status === 'failed' && <chakra.p m="10px 0 0" fontSize="12px" color="hg.warning.text">{`Could not read the rate limits (${ctx.rateLimits.error}).`}</chakra.p>}
            {limits.length > 0 && (
                <Group title="Set IBC rate limits again">
                    <chakra.p m="0 0 6px" fontSize="12px" color="hg.text.faint">
                        Governance may raise a quota as well as lower it. The window stays as it is; the update starts its counted flow from zero.
                    </chakra.p>
                    {limits.map((l) => {
                        const on = picked.rateLimits.some((p) => rateLimitKey(p) === rateLimitKey(l));
                        const q = quotaOf(l);
                        const name = `${l.denom} on ${l.channelId}`;
                        return (
                            <Box key={rateLimitKey(l)} py="4px">
                                <Check label={`${name} (now ${l.maxPercentSend}% out / ${l.maxPercentRecv}% in per ${l.durationHours} h)`} checked={on} disabled={disabled} onChange={() => tickLimit(l)} />
                                {on && (
                                    <Flex gap="8px" pl="24px" wrap="wrap">
                                        <Input w="120px" aria-label={`${name}: % out`} value={q.send} onChange={(e) => setQuota(l, 'send')(e.target.value)} disabled={disabled} />
                                        <Input w="120px" aria-label={`${name}: % in`} value={q.recv} onChange={(e) => setQuota(l, 'recv')(e.target.value)} disabled={disabled} />
                                    </Flex>
                                )}
                            </Box>
                        );
                    })}
                </Group>
            )}
            <chakra.p m="10px 0 0" fontSize="12px" color="hg.text.faint">
                A halted chain is not here: the halt hits at the next block, before any proposal could be voted on.
            </chakra.p>

            <Flex direction="column" gap="10px" mt="14px">
                <Box>
                    <Label>Title</Label>
                    <Input aria-label="Proposal title" value={title} onChange={(e) => change(setTitle)(e.target.value)} disabled={disabled} />
                </Box>
                <Box>
                    <Label>Summary</Label>
                    <Textarea aria-label="Proposal summary" rows={5} value={summaryText} onChange={(e) => change(setSummary)(e.target.value)} disabled={disabled} />
                </Box>
                <Box>
                    <Label>Metadata (optional, e.g. a link)</Label>
                    <Input aria-label="Proposal metadata" fontFamily="mono" value={metadata} onChange={(e) => change(setMetadata)(e.target.value)} disabled={disabled} />
                </Box>
                <Box>
                    <Label>{`Deposit (${ticker})`}</Label>
                    <Input aria-label="Deposit" fontFamily="mono" w={{base: '100%', md: '240px'}} value={depositText} onChange={(e) => change(setDeposit)(e.target.value)} disabled={disabled} />
                    {rules?.unsupported && <chakra.p m="4px 0 0" fontSize="12px" color="hg.warning.text">{rules.unsupported}</chakra.p>}
                    {rules ? (
                        <chakra.p m="4px 0 0" fontSize="12px" color="hg.text.faint" data-testid="guardian-gov-deposit-rules">
                            {`The vote starts at ${fromMicro(fullDeposit(rules, expedited), decimals)} ${ticker}. The chain takes the proposal from ${fromMicro(requiredInitialDeposit(rules, expedited), decimals)} ${ticker} (min_initial_deposit_ratio ${rules.minInitialRatio}, min_deposit_ratio ${rules.minDepositRatio}).`}
                        </chakra.p>
                    ) : ctx.govParams.status === 'failed' ? (
                        <chakra.p m="4px 0 0" fontSize="12px" color="hg.warning.text">{`Could not read the gov params (${ctx.govParams.error}): the chain checks the deposit.`}</chakra.p>
                    ) : null}
                </Box>
                {rules?.expeditedAllowed && (
                    <Check label="Expedited: a shorter vote with a higher threshold and a higher deposit" checked={expedited} disabled={disabled} onChange={() => change(setExpedited)(!expedited)} />
                )}
            </Flex>
            <Actions disabled={disabled} error={error} label="Review the proposal" onClick={review} />
        </>
    );
}
