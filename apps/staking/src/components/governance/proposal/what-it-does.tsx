'use client';

import {useState} from 'react';
import {Box, Button, Grid, HStack, Link, Stack, Text} from '@chakra-ui/react';
import {LuChevronDown, LuChevronUp, LuCoins, LuFileText, LuRefreshCw, LuSlidersHorizontal, LuCable, LuNewspaper, LuPuzzle, LuTriangleAlert, LuMessageSquareText} from 'react-icons/lu';
import {AppLink, getExplorerAccountURL, getExplorerProposalURL, IconTile, plural, truncateAddress, type GovCoin, type GovProposal} from '@bze/bze-ui-kit';
import {describeProposal, humanise, type Action, type Entry, type Part} from '@/lib/governance/describe';
import {moduleName} from '@/lib/governance/describe/modules';
import {coinText, coinsText, isOpen, type DenomResolver} from '@/lib/governance/details';
import {Panel} from './panel';

// One box per proposal message, in plain words (the describers are BZE
// Scan's), plus the messages as JSON behind "Show technical details".

const LABELS: Record<Action['type'], string> = {
    upgrade: 'Software upgrade',
    cancel_upgrade: 'Cancel software upgrade',
    spend: 'Community pool spend',
    params: 'Parameter change',
    publisher: 'CoinTrunk publisher',
    domain: 'CoinTrunk domain',
    ibc_client: 'Cross-chain repair',
    sentence: 'Chain change',
    text: 'Text proposal',
    other: 'Other',
};

const ICONS: Record<Action['type'], React.ComponentType<{size?: number}>> = {
    upgrade: LuRefreshCw,
    cancel_upgrade: LuRefreshCw,
    spend: LuCoins,
    params: LuSlidersHorizontal,
    publisher: LuNewspaper,
    domain: LuNewspaper,
    ibc_client: LuCable,
    sentence: LuMessageSquareText,
    text: LuFileText,
    other: LuPuzzle,
};

const Strong = ({children}: {children: React.ReactNode}) => <Text as="strong" color="fg">{children}</Text>;

const Mono = ({children}: {children: React.ReactNode}) => (
    <Text as="span" fontFamily="mono" color="fg" wordBreak="break-all">{children}</Text>
);

const BECH32 = /^bze1[02-9ac-hj-np-z]{38,58}$/;

/** An explorer link for a bze1 address; anything else (the body is untrusted) as plain text. */
function Address({address}: {address: string}) {
    if (!BECH32.test(address)) return <Mono>{address}</Mono>;
    return (
        <Link href={getExplorerAccountURL(encodeURIComponent(address))} target="_blank" rel="noopener noreferrer" fontFamily="mono" color="hg.link" title={address}>
            {truncateAddress(address)}
        </Link>
    );
}

/** An object of exactly `{denom, amount}`, a whole-number amount, as a coin; else null. */
function asCoin(value: unknown): GovCoin | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const keys = Object.keys(value);
    if (keys.length !== 2 || !keys.includes('denom') || !keys.includes('amount')) return null;
    const {denom, amount} = value as Record<string, unknown>;
    if (typeof denom !== 'string' || denom === '' || (typeof amount !== 'string' && typeof amount !== 'number')) return null;
    const text = String(amount);
    return /^\d+$/.test(text) ? {denom, amount: text} : null;
}

/** An object or a list: a coin or a non-empty list of coins as `50,000 BZE`, anything else as JSON. */
function objectText(value: object, resolve?: DenomResolver): string {
    const coin = asCoin(value);
    if (coin) return coinText(coin, resolve);
    if (Array.isArray(value) && value.length > 0) {
        const list = value.map(asCoin);
        if (list.every((c): c is GovCoin => c !== null)) return coinsText(list, resolve);
    }
    return JSON.stringify(value);
}

/** A raw value: a legacy param's JSON-encoded string decoded, text as is, coins in words, anything else as JSON. */
function valueText(value: unknown, resolve?: DenomResolver): string {
    if (typeof value === 'string') {
        try {
            const parsed: unknown = JSON.parse(value);
            return typeof parsed === 'string' ? parsed : typeof parsed === 'object' && parsed !== null ? objectText(parsed, resolve) : String(parsed);
        } catch {
            return value;
        }
    }
    return typeof value === 'object' && value !== null ? objectText(value, resolve) : String(value);
}

/** `Sets the DAO module's parameter:`, `Sets all 5 parameters of the DAO module:`, `Changes 2 parameters of the staking module:`. */
function paramsText(module: string, count: number, whole: boolean): string {
    const name = moduleName(module);
    if (count === 1) return whole ? `Sets the ${name} module's parameter:` : `Changes a parameter of the ${name} module:`;
    return `${whole ? 'Sets all' : 'Changes'} ${count} ${plural(count, 'parameter', 'parameters')} of the ${name} module:`;
}

function EntryTable({entries, resolve}: {entries: Entry[]; resolve?: DenomResolver}) {
    return (
        <Grid templateColumns={{base: 'minmax(0, 1fr)', md: 'minmax(0, 220px) minmax(0, 1fr)'}} columnGap="4" rowGap={{base: '0.5', md: '1.5'}} fontSize="sm">
            {entries.map((e) => (
                <Box key={e.key} display="contents">
                    <Text color="fg.muted" mt={{base: '1.5', md: '0'}}>{humanise(e.key)}</Text>
                    <Text fontFamily="mono" fontSize="xs" color="fg" wordBreak="break-all" alignSelf="center">{valueText(e.value, resolve)}</Text>
                </Box>
            ))}
        </Grid>
    );
}

/** A sentence's parts: tokens by ticker (raw denom when unknown), accounts as explorer links. */
function Parts({parts, resolve}: {parts: Part[]; resolve?: DenomResolver}) {
    return (
        <>
            {parts.map((part, i) =>
                typeof part === 'string'
                    ? <span key={i}>{part}</span>
                    : 'denom' in part
                        ? <Strong key={i}>{resolve?.(part.denom)?.ticker ?? part.denom}</Strong>
                        : <Address key={i} address={part.address} />,
            )}
        </>
    );
}

function ActionText({action, proposal, resolve}: {action: Action; proposal: GovProposal; resolve?: DenomResolver}) {
    switch (action.type) {
        case 'upgrade':
            return (
                <>
                    <Text fontSize="sm" color="fg.muted">
                        {'Upgrades the BeeZee software to '}<Strong>{action.name}</Strong>
                        {action.height != null && <>{' at block '}<Strong>{action.height.toLocaleString('en-US')}</Strong></>}
                        {'. Validators switch to the new version at that block; your stake and balances stay as they are.'}
                    </Text>
                    {isOpen(proposal) && (
                        <Box fontSize="13px">
                            <AppLink app="explorer" href={getExplorerProposalURL(proposal.id)} flush>Explorer</AppLink>
                        </Box>
                    )}
                </>
            );
        case 'cancel_upgrade':
            return <Text fontSize="sm" color="fg.muted">Cancels the software upgrade planned by an earlier proposal.</Text>;
        case 'spend':
            return (
                <Text fontSize="sm" color="fg.muted">
                    {'Sends '}<Strong>{coinsText(action.amount, resolve)}</Strong>{' from the community pool to '}
                    {action.recipient ? <Address address={action.recipient} /> : 'an unknown account'}
                    {'.'}
                </Text>
            );
        case 'params':
            return (
                <>
                    <Text fontSize="sm" color="fg.muted">{paramsText(action.module, action.entries.length, action.whole)}</Text>
                    <EntryTable entries={action.entries} resolve={resolve} />
                </>
            );
        case 'publisher':
            return (
                <Text fontSize="sm" color="fg.muted">
                    {`${action.add ? 'Adds' : 'Removes'} `}<Strong>{action.name ?? 'a publisher'}</Strong>
                    {action.address && <>{' ('}<Address address={action.address} />{')'}</>}
                    {action.add ? ' as a CoinTrunk publisher.' : ' from the CoinTrunk publishers.'}
                </Text>
            );
        case 'domain':
            return (
                <Text fontSize="sm" color="fg.muted">
                    {`${action.add ? 'Adds' : 'Removes'} `}<Strong>{action.domain ?? 'a domain'}</Strong>
                    {action.add ? ' to the domains CoinTrunk articles can link to.' : ' from the domains CoinTrunk articles can link to.'}
                </Text>
            );
        case 'ibc_client':
            return (
                <Text fontSize="sm" color="fg.muted">
                    {'Repairs the connection to chain client '}<Mono>{action.subject ?? '?'}</Mono>
                    {action.substitute && <>{', taking over the state of client '}<Mono>{action.substitute}</Mono></>}
                    {'. Transfers over it work again once the proposal passes.'}
                </Text>
            );
        case 'sentence':
            return (
                <>
                    <Text fontSize="sm" color="fg.muted"><Parts parts={action.title} resolve={resolve} />{'.'}</Text>
                    {action.details.map((line, i) => (
                        <Text key={i} fontSize="sm" color="fg.muted" data-testid="action-detail"><Parts parts={line} resolve={resolve} /></Text>
                    ))}
                </>
            );
        case 'text':
            return (
                <Text fontSize="sm" color="fg.muted">
                    Changes nothing on chain. A text proposal asks the community for a decision; its description says what.
                </Text>
            );
        case 'other':
            return action.entries.length > 0
                ? <EntryTable entries={action.entries} resolve={resolve} />
                : <Text fontSize="sm" color="fg.muted">No details.</Text>;
    }
}

function ActionBox({action, proposal, resolve}: {action: Action; proposal: GovProposal; resolve?: DenomResolver}) {
    const emergency = action.type === 'sentence' && action.emergency;
    const Icon = emergency ? LuTriangleAlert : ICONS[action.type];
    return (
        <HStack
            align="flex-start"
            gap="3.5"
            bg="hg.inset"
            borderWidth="1px"
            borderColor="app.subtle"
            borderRadius="14px"
            p="16px"
            data-testid="action"
            data-action={action.type}
            data-emergency={emergency || undefined}
        >
            <Box hideBelow="md"><IconTile icon={<Icon />} size={36} /></Box>
            <Stack gap="1" minW="0" flex="1">
                <Text fontSize="15px" fontWeight="bold">{action.type === 'other' ? action.title : emergency ? 'Emergency action' : LABELS[action.type]}</Text>
                <ActionText action={action} proposal={proposal} resolve={resolve} />
            </Stack>
        </HStack>
    );
}

export function WhatItDoes({proposal, resolve}: {proposal: GovProposal; resolve?: DenomResolver}) {
    const [showRaw, setShowRaw] = useState(false);
    const actions = describeProposal(proposal);
    const hasMessages = (proposal.messages ?? []).length > 0;

    return (
        <Panel headingId="what-h" title="What it does if it passes" px={{base: '16px', md: '24px'}} py={{base: '16px', md: '22px'}} gap="16px">
            {actions.map((action, i) => <ActionBox key={i} action={action} proposal={proposal} resolve={resolve} />)}
            {hasMessages && (
                <>
                    <Button
                        variant="plain"
                        size="xs"
                        alignSelf="flex-start"
                        px="0"
                        color="hg.text.secondary"
                        fontWeight="semibold"
                        _hover={{color: 'fg'}}
                        aria-expanded={showRaw}
                        onClick={() => setShowRaw((v) => !v)}
                    >
                        {showRaw ? 'Hide technical details' : 'Show technical details'}
                        {showRaw ? <LuChevronUp /> : <LuChevronDown />}
                    </Button>
                    {showRaw && (
                        <Box as="pre" data-testid="raw-messages" m="0" px="4" py="3.5" borderRadius="hg.md" bg="hg.inset" fontFamily="mono" fontSize="xs" lineHeight="1.6" overflowX="auto" whiteSpace="pre">
                            {JSON.stringify(proposal.messages, null, 2)}
                        </Box>
                    )}
                </>
            )}
        </Panel>
    );
}
