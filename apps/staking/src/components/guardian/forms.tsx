'use client';

import {useState, type ReactNode} from 'react';
import {Box, Button, chakra, Flex, Input, NativeSelect, Textarea} from '@chakra-ui/react';
import {hgVariant} from '@bze/bze-ui-kit';
import type {EncodeObject} from '@bze/bzejs/types';
import {
    buildBlockDenom, buildCloseChannel, buildDisableMessages, buildHaltChain, buildHaltTradingDenoms, buildPauseAutomation,
    buildTightenRateLimit, byteLength, disableableTypeUrls, MAX_HALT_REASON_BYTES, splitList, type Built,
} from '@/lib/guardian/messages';
import type {Loaded} from '@/hooks/useGuardianData';
import type {GuardianState, RateLimitQuota, TransferChannel} from '@/query/guardian';

// One form per guardian message. A form builds its message with the pure
// builders in lib/guardian/messages (the chain's own checks) and hands it to
// the page's review step; it never signs anything itself. Every picker has a
// typed fallback for when its list did not load or misses the item.

export interface GuardianFormContext {
    /** The connected wallet ("" when none). */
    signer: string;
    /** Locked on a confirmed guardian mismatch or without a wallet. */
    disabled: boolean;
    state: Loaded<GuardianState>;
    rateLimits: Loaded<RateLimitQuota[]>;
    channels: Loaded<TransferChannel[]>;
    /** The chain's tokens, for the pickers. */
    tokens: {denom: string; ticker: string}[];
    chainId: string;
    nativeDenom: string;
    /** The message types the apps know (the signing registry). */
    knownTypeUrls: string[];
}

export interface GuardianFormProps {
    ctx: GuardianFormContext;
    /** A built message and what the page's state warns about it. */
    onReview: (msg: EncodeObject, warnings: string[]) => void;
    /** An input changed: a review built from the old inputs is no longer valid. */
    onEdit: () => void;
}

/** A setter that also tells the page the form changed. */
const edited = <T,>(onEdit: () => void, set: (v: T) => void) => (v: T) => {
    onEdit();
    set(v);
};

const EMPTY_STATE: GuardianState = {blockedDenoms: [], closedChannels: [], automationPaused: false, disabledMessages: [], haltedDenoms: []};
const stateOf = (ctx: GuardianFormContext): GuardianState => (ctx.state.status === 'ok' ? ctx.state.value : EMPTY_STATE);

const tokenLabel = (t: {denom: string; ticker: string}) => (t.ticker && t.ticker !== t.denom ? `${t.ticker} (${t.denom})` : t.denom);

/** The form's Review button and the builder's refusal. */
function useReview(onReview: GuardianFormProps['onReview']) {
    const [error, setError] = useState('');
    const submit = (b: Built) => {
        if (!b.ok) {
            setError(b.error);
            return;
        }
        setError('');
        onReview(b.msg, b.warnings);
    };
    return {error, submit};
}

export function Actions({disabled, error, onClick, label = 'Review'}: {disabled: boolean; error: string; onClick: () => void; label?: string}) {
    return (
        <Flex direction="column" gap="8px" mt="12px" align="flex-start">
            {error && <chakra.p m="0" fontSize="14px" color="hg.danger.text" role="alert">{error}</chakra.p>}
            <Button variant={hgVariant('primary')} onClick={onClick} disabled={disabled}>{label}</Button>
        </Flex>
    );
}

export function Label({children}: {children: ReactNode}) {
    return <chakra.span display="block" fontSize="13px" fontWeight="600" color="hg.text.secondary" mb="4px">{children}</chakra.span>;
}

function ListNote<T>({list, what}: {list: Loaded<T>; what: string}) {
    if (list.status === 'failed') return <chakra.p m="4px 0 0" fontSize="12px" color="hg.warning.text">{`Could not read the ${what} (${list.error}). Type it below.`}</chakra.p>;
    if (list.status === 'loading') return <chakra.p m="4px 0 0" fontSize="12px" color="hg.text.faint">{`Loading the ${what}…`}</chakra.p>;
    return null;
}

/** A select with a typed override: what is typed wins. */
function PickOrType({label, options, picked, onPick, typed, onType, placeholder, disabled}: {
    label: string;
    options: {value: string; label: string}[];
    picked: string;
    onPick: (v: string) => void;
    typed: string;
    onType: (v: string) => void;
    placeholder: string;
    disabled: boolean;
}) {
    return (
        <Flex direction={{base: 'column', md: 'row'}} gap="8px">
            <NativeSelect.Root flex="1" minW="0" disabled={disabled}>
                <NativeSelect.Field aria-label={`${label}: pick`} value={picked} onChange={(e) => onPick(e.target.value)}>
                    <option value="">{options.length === 0 ? 'Nothing to pick' : 'Pick…'}</option>
                    {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </NativeSelect.Field>
                <NativeSelect.Indicator />
            </NativeSelect.Root>
            <Input
                flex="1" minW="0" fontFamily="mono" aria-label={`${label}: or type it`} placeholder={placeholder}
                value={typed} onChange={(e) => onType(e.target.value)} disabled={disabled}
            />
        </Flex>
    );
}

/** Checkboxes with a typed list on top: both are sent. */
function MultiPick({label, options, picked, onToggle, typed, onType, placeholder, disabled}: {
    label: string;
    options: {value: string; label: string}[];
    picked: string[];
    onToggle: (v: string) => void;
    typed: string;
    onType: (v: string) => void;
    placeholder: string;
    disabled: boolean;
}) {
    return (
        <Flex direction="column" gap="8px">
            {options.length > 0 && (
                <Box maxH="220px" overflowY="auto" borderWidth="1px" borderColor="hg.hairline" borderRadius="8px" px="10px" py="6px" role="group" aria-label={`${label}: pick`}>
                    {options.map((o) => (
                        <chakra.label key={o.value} display="flex" gap="8px" alignItems="center" py="3px" fontSize="14px" cursor={disabled ? 'default' : 'pointer'}>
                            <input type="checkbox" checked={picked.includes(o.value)} onChange={() => onToggle(o.value)} disabled={disabled} />
                            <chakra.span wordBreak="break-all">{o.label}</chakra.span>
                        </chakra.label>
                    ))}
                </Box>
            )}
            <Textarea
                fontFamily="mono" rows={2} aria-label={`${label}: or type them`} placeholder={placeholder}
                value={typed} onChange={(e) => onType(e.target.value)} disabled={disabled}
            />
        </Flex>
    );
}

const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

// --- 1 -----------------------------------------------------------------------

export function CloseChannelForm({ctx, onReview, onEdit}: GuardianFormProps) {
    const [picked, setPicked] = useState('');
    const [typed, setTyped] = useState('');
    const {error, submit} = useReview(onReview);
    const closed = stateOf(ctx).closedChannels;
    const options = ctx.channels.status === 'ok'
        ? ctx.channels.value.map((c) => {
            const label = c.counterpartyChannelId ? `${c.channelId} (${c.counterpartyChannelId} on the other chain)` : c.channelId;
            return {value: c.channelId, label: closed.includes(c.channelId) ? `${label}, closed now?` : label};
        })
        : [];
    return (
        <>
            <Label>Open transfer channel</Label>
            <PickOrType label="Channel" options={options} picked={picked} onPick={edited(onEdit, setPicked)} typed={typed} onType={edited(onEdit, setTyped)} placeholder="channel-3" disabled={ctx.disabled} />
            <ListNote list={ctx.channels} what="open channels" />
            <Actions disabled={ctx.disabled} error={error} onClick={() => submit(buildCloseChannel(ctx.signer, {channelId: typed.trim() || picked}, {closedChannels: closed}))} />
        </>
    );
}

// --- 2 -----------------------------------------------------------------------

export function BlockDenomForm({ctx, onReview, onEdit}: GuardianFormProps) {
    const [picked, setPicked] = useState('');
    const [typed, setTyped] = useState('');
    const {error, submit} = useReview(onReview);
    const blocked = stateOf(ctx).blockedDenoms;
    const options = ctx.tokens.map((t) => ({value: t.denom, label: blocked.includes(t.denom) ? `${tokenLabel(t)}, blocked now?` : tokenLabel(t)}));
    return (
        <>
            <Label>Token</Label>
            <PickOrType label="Token" options={options} picked={picked} onPick={edited(onEdit, setPicked)} typed={typed} onType={edited(onEdit, setTyped)} placeholder="ibc/ABC… (exact on-chain denom)" disabled={ctx.disabled} />
            <Actions disabled={ctx.disabled} error={error} onClick={() => submit(buildBlockDenom(ctx.signer, {denom: typed.trim() || picked}, {blockedDenoms: blocked}))} />
        </>
    );
}

// --- 3 -----------------------------------------------------------------------

const limitKey = (l: {channelId: string; denom: string}) => `${l.channelId}|${l.denom}`;

export function TightenRateLimitForm({ctx, onReview, onEdit}: GuardianFormProps) {
    const [picked, setPicked] = useState('');
    const [typedDenom, setTypedDenom] = useState('');
    const [typedChannel, setTypedChannel] = useState('');
    const [send, setSend] = useState('');
    const [recv, setRecv] = useState('');
    const {error, submit} = useReview(onReview);
    const limits = ctx.rateLimits.status === 'ok' ? ctx.rateLimits.value : [];
    const fromList = limits.find((l) => limitKey(l) === picked);
    const denom = typedDenom.trim() || fromList?.denom || '';
    const channelId = typedChannel.trim() || fromList?.channelId || '';
    const current = limits.find((l) => l.denom === denom && l.channelId === channelId);
    return (
        <>
            <Label>Rate limit</Label>
            <NativeSelect.Root disabled={ctx.disabled}>
                <NativeSelect.Field aria-label="Rate limit: pick" value={picked} onChange={(e) => edited(onEdit, setPicked)(e.target.value)}>
                    <option value="">{limits.length === 0 ? 'Nothing to pick' : 'Pick…'}</option>
                    {limits.map((l) => {
                        const t = ctx.tokens.find((x) => x.denom === l.denom);
                        return <option key={limitKey(l)} value={limitKey(l)}>{`${t ? tokenLabel(t) : l.denom} on ${l.channelId}: ${l.maxPercentSend}% out / ${l.maxPercentRecv}% in`}</option>;
                    })}
                </NativeSelect.Field>
                <NativeSelect.Indicator />
            </NativeSelect.Root>
            <ListNote list={ctx.rateLimits} what="rate limits" />
            <Flex mt="8px" gap="8px" direction={{base: 'column', md: 'row'}}>
                <Input fontFamily="mono" aria-label="Rate limit denom: or type it" placeholder="denom, e.g. ubze" value={typedDenom} onChange={(e) => edited(onEdit, setTypedDenom)(e.target.value)} disabled={ctx.disabled} />
                <Input fontFamily="mono" aria-label="Rate limit channel: or type it" placeholder="channel-3" value={typedChannel} onChange={(e) => edited(onEdit, setTypedChannel)(e.target.value)} disabled={ctx.disabled} />
            </Flex>
            <chakra.p m="8px 0" fontSize="14px" color="fg.muted" data-testid="tighten-current">
                {current
                    ? `Now: ${current.maxPercentSend}% out / ${current.maxPercentRecv}% in per ${current.durationHours || '?'} h. Each can only go down; 0 stops that direction.`
                    : 'Current quotas unknown for this pair: each new quota must be at most the current one, or the chain refuses it. 0 stops that direction.'}
            </chakra.p>
            <Flex gap="8px">
                <Box flex="1">
                    <Label>New outgoing %</Label>
                    <Input inputMode="numeric" aria-label="New outgoing percent" placeholder={current?.maxPercentSend ?? '0–100'} value={send} onChange={(e) => edited(onEdit, setSend)(e.target.value)} disabled={ctx.disabled} />
                </Box>
                <Box flex="1">
                    <Label>New incoming %</Label>
                    <Input inputMode="numeric" aria-label="New incoming percent" placeholder={current?.maxPercentRecv ?? '0–100'} value={recv} onChange={(e) => edited(onEdit, setRecv)(e.target.value)} disabled={ctx.disabled} />
                </Box>
            </Flex>
            <Actions
                disabled={ctx.disabled} error={error}
                onClick={() => submit(buildTightenRateLimit(ctx.signer, {denom, channelId, maxPercentSend: send, maxPercentRecv: recv}, current))}
            />
        </>
    );
}

// --- 4 -----------------------------------------------------------------------

export function HaltTradingDenomsForm({ctx, onReview, onEdit}: GuardianFormProps) {
    const [picked, setPicked] = useState<string[]>([]);
    const [typed, setTyped] = useState('');
    const {error, submit} = useReview(onReview);
    const halted = stateOf(ctx).haltedDenoms;
    const options = ctx.tokens
        .filter((t) => t.denom !== ctx.nativeDenom)
        .map((t) => ({value: t.denom, label: halted.includes(t.denom) ? `${tokenLabel(t)}, already halted` : tokenLabel(t)}));
    return (
        <>
            <Label>Tokens</Label>
            <MultiPick
                label="Tokens" options={options} picked={picked} onToggle={(v) => { onEdit(); setPicked((p) => toggle(p, v)); }}
                typed={typed} onType={edited(onEdit, setTyped)} placeholder="more denoms, separated by spaces or commas" disabled={ctx.disabled}
            />
            <Actions disabled={ctx.disabled} error={error} onClick={() => submit(buildHaltTradingDenoms(ctx.signer, {denoms: [...picked, ...splitList(typed)]}, {nativeDenom: ctx.nativeDenom}))} />
        </>
    );
}

// --- 5 -----------------------------------------------------------------------

export function PauseAutomationForm({ctx, onReview}: GuardianFormProps) {
    const {error, submit} = useReview(onReview);
    const paused = ctx.state.status === 'ok' && ctx.state.value.automationPaused;
    return (
        <>
            <chakra.p m="0" fontSize="14px" color="fg.muted">{paused ? 'The automation is paused now.' : 'The automation is running (or its state could not be read).'}</chakra.p>
            <Actions disabled={ctx.disabled} error={error} label="Review the pause" onClick={() => submit(buildPauseAutomation(ctx.signer, {automationPaused: paused}))} />
        </>
    );
}

// --- 6 -----------------------------------------------------------------------

export function DisableMessagesForm({ctx, onReview, onEdit}: GuardianFormProps) {
    const [picked, setPicked] = useState<string[]>([]);
    const [typed, setTyped] = useState('');
    const {error, submit} = useReview(onReview);
    const disabled = stateOf(ctx).disabledMessages;
    const options = disableableTypeUrls(ctx.knownTypeUrls).map((url) => ({value: url, label: disabled.includes(url) ? `${url}, disabled now?` : url}));
    return (
        <>
            <Label>Message types</Label>
            <MultiPick
                label="Message types" options={options} picked={picked} onToggle={(v) => { onEdit(); setPicked((p) => toggle(p, v)); }}
                typed={typed} onType={edited(onEdit, setTyped)} placeholder="/bze.tradebin.MsgMultiSwap, more separated by spaces" disabled={ctx.disabled}
            />
            <chakra.p m="6px 0 0" fontSize="12px" color="hg.text.faint">
                Governance, circuit, upgrade and guardian messages and the x/dao submit, vote and settle messages can never be disabled. A type the chain does not know is refused by the simulation.
            </chakra.p>
            <Actions disabled={ctx.disabled} error={error} onClick={() => submit(buildDisableMessages(ctx.signer, {typeUrls: [...picked, ...splitList(typed)]}, {disabledMessages: disabled}))} />
        </>
    );
}

// --- 7 -----------------------------------------------------------------------

export function HaltChainForm({ctx, onReview, onEdit}: GuardianFormProps) {
    const [reason, setReason] = useState('');
    const [confirmation, setConfirmation] = useState('');
    const {error, submit} = useReview(onReview);
    const bytes = byteLength(reason.trim());
    return (
        <>
            <Label>Reason (published in the chain&apos;s event)</Label>
            <Textarea aria-label="Halt reason" rows={2} value={reason} onChange={(e) => edited(onEdit, setReason)(e.target.value)} disabled={ctx.disabled} />
            <chakra.p m="4px 0 8px" fontSize="12px" color={bytes > MAX_HALT_REASON_BYTES ? 'hg.danger.text' : 'hg.text.faint'}>{`${bytes} / ${MAX_HALT_REASON_BYTES} bytes`}</chakra.p>
            <Label>{`Type the chain id ${ctx.chainId} to confirm`}</Label>
            <Input fontFamily="mono" aria-label="Chain id confirmation" autoComplete="off" value={confirmation} onChange={(e) => edited(onEdit, setConfirmation)(e.target.value)} disabled={ctx.disabled} />
            <Actions
                disabled={ctx.disabled || confirmation !== ctx.chainId} error={error} label="Review the halt"
                onClick={() => submit(buildHaltChain(ctx.signer, {reason, confirmation}, {chainId: ctx.chainId}))}
            />
        </>
    );
}
