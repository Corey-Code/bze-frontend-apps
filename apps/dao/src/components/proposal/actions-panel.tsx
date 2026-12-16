'use client';

import {chakra, Flex} from '@chakra-ui/react';
import type {DaoCoin} from '@bze/bze-ui-kit';
import {AddressLine, Panel} from '@/components/dao/page/panel';
import {PlainText} from '@/components/ui/plain-text';
import {nominateEntry, withdrawEntry} from '@/lib/actions/admin';
import {electorateEntry} from '@/lib/actions/electorate';
import {membersEntry} from '@/lib/actions/members';
import {metadataEntry} from '@/lib/actions/metadata';
import {subDaoSummary, type ConfigChange, type MsgAction} from '@/lib/proposal-describe';
import {TOKEN_RENOUNCE_NOTE, tokenTitle} from '@/lib/propose/composer-text';
import {truncateAddress} from '@bze/bze-ui-kit';

interface Props {
    actions: MsgAction[];
    formatCoin: (coin: DaoCoin) => string;
    nameOf: (address: string) => string | undefined;
    /** The account every message is signed by, when the page knows it (the composer does). */
    signer?: string;
    /** The account of a DAO an admin execute runs actions as (the composer knows its SubDAOs). */
    signerOf?: (daoId: string) => string | undefined;
    /** What is known of a DAO a message names by id (the DAO itself, a SubDAO): its name, else its account; without either its number is shown. */
    daoOf?: (daoId: string) => DaoRef | undefined;
    /** The proposal's messages as the chain holds them: shown as one raw JSON list, in order, under the actions. */
    raw?: readonly unknown[];
    /** The wording around the actions; the defaults are a proposal's. The admin console words them for what it signs. */
    wording?: Partial<PanelWording>;
    /** Every action shown open (what is about to be signed is read, not folded away). */
    expanded?: boolean;
}

/** A DAO as a preview names it. */
export interface DaoRef {
    name?: string;
    address?: string;
}

export interface PanelWording {
    title: string;
    /** The sentence under the title when there are actions; null for none. */
    runs: string | null;
    /** What the signer line starts with, before the account. */
    signedBy: string;
    empty: string;
}

const PROPOSAL_WORDING: PanelWording = {
    title: 'Actions if it passes',
    runs: 'They run as the DAO, all or nothing, once the proposal passes.',
    signedBy: 'Every message is signed by the DAO account',
    empty: "This is a text-only proposal: it asks for no action. Passing it only records the DAO's decision.",
};

const Fact = ({children, testId}: {children: React.ReactNode; testId?: string}) => (
    <chakra.p m="0" fontSize="14px" overflowWrap="anywhere" data-testid={testId}>{children}</chakra.p>
);

const Addresses = ({list, nameOf}: {list: string[]; nameOf: Props['nameOf']}) => (
    <Flex direction="column" gap="2px">{list.map((a) => <AddressLine key={a} address={a} name={nameOf(a)} />)}</Flex>
);

const ChangeLine = ({change}: {change: ConfigChange}) => (
    <chakra.li fontSize="14px" data-testid="config-change">
        <chakra.span fontWeight="600">{change.label}</chakra.span>
        {change.before !== null && <chakra.span color="fg.muted">{`: ${change.before} → `}</chakra.span>}
        {change.before === null && ': '}
        <chakra.span>{change.after}</chakra.span>
    </chakra.li>
);

/**
 * A DAO a message names by its number, in words: its name, else its account (named or short), else, when
 * nothing about it is known here, its number, so a voter can still tell which DAO it is.
 */
const daoLabel = (daoId: string, {daoOf, signerOf, nameOf}: Pick<Props, 'daoOf' | 'signerOf' | 'nameOf'>): string => {
    const ref = daoOf?.(daoId);
    if (ref?.name) return ref.name;
    const address = ref?.address ?? signerOf?.(daoId);
    if (address) return nameOf(address) ?? truncateAddress(address);
    return `DAO ${daoId}`;
};

export const Described = ({action, formatCoin, nameOf, signerOf, daoOf}: {action: MsgAction} & Omit<Props, 'actions' | 'signer' | 'raw'>) => {
    const dao = (daoId: string) => daoLabel(daoId, {daoOf, signerOf, nameOf});
    switch (action.type) {
        case 'send':
            return (
                <Flex direction="column" gap="4px">
                    <Fact testId="action-title">{`Send ${action.amount.map(formatCoin).join(', ') || 'nothing'}${action.fromDao ? ' from the DAO' : action.subDao ? ` from the SubDAO ${dao(action.subDao)}` : ''}`}</Fact>
                    <Flex gap="6px" align="center" wrap="wrap" fontSize="13px" color="fg.muted"><span>to</span><AddressLine address={action.to} name={nameOf(action.to)} /></Flex>
                    {!action.fromDao && !action.subDao && action.from && <Fact>{'Paid from an account other than the DAO\'s own: the proposal cannot spend it.'}</Fact>}
                </Flex>
            );
        case 'update_config':
            return (
                <Flex direction="column" gap="4px">
                    <Fact testId="action-title">Change the voting rules</Fact>
                    {action.unchanged && <Fact>It sets the same rules the DAO had when the proposal was submitted.</Fact>}
                    <chakra.ul m="0" ps="18px" display="flex" flexDirection="column" gap="2px">{action.changes.map((c) => <ChangeLine key={c.field} change={c} />)}</chakra.ul>
                </Flex>
            );
        case 'update_metadata':
            return (
                <Flex direction="column" gap="4px">
                    <Fact testId="action-title">{metadataEntry.label}</Fact>
                    <Fact>{`Name: ${action.name}`}</Fact>
                    {action.description && <PlainText text={action.description} color="fg.muted" />}
                </Flex>
            );
        case 'update_members':
            return (
                <Flex direction="column" gap="6px">
                    <Fact testId="action-title">{membersEntry.label}</Fact>
                    {action.add.length > 0 && <><Fact>{`Add ${action.add.length}`}</Fact><Addresses list={action.add} nameOf={nameOf} /></>}
                    {action.remove.length > 0 && <><Fact>{`Remove ${action.remove.length}`}</Fact><Addresses list={action.remove} nameOf={nameOf} /></>}
                </Flex>
            );
        case 'update_electorate':
            return (
                <Flex direction="column" gap="4px">
                    <Fact testId="action-title">{electorateEntry.label}</Fact>
                    <Fact>
                        {action.srIds.length === 0 && !action.drDenom
                            ? 'No sources: nobody would be able to vote.'
                            : [...action.srIds.map((id) => `Staking reward ${Number(id) || id}`), ...(action.drDenom ? [`Denom Reward of ${action.drDenom}`] : [])].join(', ')}
                    </Fact>
                </Flex>
            );
        case 'nominate_admin':
            return action.toVoters
                ? <Fact testId="action-title">{`${nominateEntry.label}${action.daoId ? ` of ${dao(action.daoId)}` : ''} to its own voters: the admin steps down and no outside account controls it.`}</Fact>
                : <Flex direction="column" gap="4px"><Fact testId="action-title">{`${nominateEntry.label}${action.daoId ? ` of ${dao(action.daoId)}` : ''} (the nominee has to accept)`}</Fact><AddressLine address={action.nominee} name={nameOf(action.nominee)} /></Flex>;
        case 'withdraw_nomination':
            return <Fact testId="action-title">{`${withdrawEntry.label}${action.daoId ? ` of ${dao(action.daoId)}` : ''}`}</Fact>;
        case 'accept_admin':
            return (
                <Flex direction="column" gap="4px">
                    <Fact testId="action-title">{`Accept the admin nomination${action.daoId ? ` of ${dao(action.daoId)}` : ''}: the nominee becomes its admin`}</Fact>
                    {action.nominee && <AddressLine address={action.nominee} name={nameOf(action.nominee)} />}
                </Flex>
            );
        case 'admin_execute':
            return (
                <Flex direction="column" gap="8px">
                    <Fact testId="action-title">{`Run ${action.actions.length === 1 ? 'an action' : `${action.actions.length} actions`} as the SubDAO ${dao(action.daoId)}`}</Fact>
                    <Flex direction="column" gap="8px" ps="12px" borderStartWidth="2px" borderColor="app.border">
                        {signerOf && (
                            <Flex gap="6px" align="center" wrap="wrap" fontSize="13px" color="fg.muted" data-testid="run-as">
                                <span>Signed by</span>
                                {signerOf(action.daoId)
                                    ? <AddressLine address={signerOf(action.daoId) as string} name={nameOf(signerOf(action.daoId) as string)} />
                                    : <span>{`${dao(action.daoId)} (its account is not known here)`}</span>}
                            </Flex>
                        )}
                        {action.actions.map((inner, i) => <Described key={i} action={inner} formatCoin={formatCoin} nameOf={nameOf} signerOf={signerOf} daoOf={daoOf} />)}
                    </Flex>
                </Flex>
            );
        case 'create_sub_dao':
            return (
                <Flex direction="column" gap="4px">
                    <Fact testId="action-title">{`Create the SubDAO ${action.name}`}</Fact>
                    <Fact>{`${subDaoSummary(action)} · run by ${nameOf(action.parent) ?? 'this DAO'}`}</Fact>
                </Flex>
            );
        case 'token_change_admin': case 'token_mint': case 'token_burn': case 'token_set_metadata': {
            const title = tokenTitle(action, formatCoin, (a) => nameOf(a) ?? truncateAddress(a));
            return (
                <Flex direction="column" gap="4px">
                    <Fact testId="action-title">{title}</Fact>
                    {action.type === 'token_change_admin' && (action.newAdmin ? <AddressLine address={action.newAdmin} name={nameOf(action.newAdmin)} /> : <Fact>{TOKEN_RENOUNCE_NOTE}</Fact>)}
                    {action.type === 'token_mint' && <AddressLine address={action.to} name={nameOf(action.to)} />}
                    {action.type === 'token_burn' && <Flex gap="6px" align="center" wrap="wrap" fontSize="13px" color="fg.muted"><span>from</span><AddressLine address={action.from} name={nameOf(action.from)} /></Flex>}
                    {action.type === 'token_set_metadata' && (
                        <>
                            {(action.name || action.symbol) && <Fact>{[action.name && `Name: ${action.name}`, action.symbol && `Symbol: ${action.symbol}`].filter(Boolean).join(' · ')}</Fact>}
                            {action.uri && <Fact>{`URI: ${action.uri}`}</Fact>}
                            {action.description && <PlainText text={action.description} color="fg.muted" />}
                        </>
                    )}
                </Flex>
            );
        }
        case 'other':
            return (
                <Flex direction="column" gap="6px">
                    <Fact testId="action-title">{action.title}</Fact>
                    <chakra.code fontSize="12px" color="fg.muted" overflowWrap="anywhere">{action.typeUrl}</chakra.code>
                    <chakra.pre m="0" p="10px" fontSize="12px" bg="hg.inset" borderRadius="8px" overflowX="auto" data-testid="action-raw">{action.json}</chakra.pre>
                </Flex>
            );
    }
};

/** What the proposal does if it passes, one collapsed item per message (and, with `raw`, every message as JSON). A proposal without messages says so. */
export const ActionsPanel = ({actions, formatCoin, nameOf, signer, signerOf, daoOf, raw, wording, expanded = false}: Props) => {
    const words = {...PROPOSAL_WORDING, ...wording};
    return (
        <Panel id="actions" title={words.title} testId="actions-panel">
            {actions.length === 0 && <chakra.p m="0" color="fg.muted" data-testid="text-only">{words.empty}</chakra.p>}
            {actions.length > 0 && words.runs && <chakra.p m="0" fontSize="13px" color="fg.muted">{words.runs}</chakra.p>}
            {actions.length > 0 && signer && (
                <Flex gap="6px" align="center" wrap="wrap" fontSize="13px" color="fg.muted" data-testid="signed-by">
                    <span>{words.signedBy}</span><AddressLine address={signer} name={nameOf(signer)} />{signerOf && <span>(the actions an admin runs for a SubDAO are signed by that DAO)</span>}
                </Flex>
            )}
            <Flex direction="column" gap="8px">
                {actions.map((action, i) => (
                    <chakra.details key={i} open={expanded || undefined} borderWidth="1px" borderColor="app.border" borderRadius="12px" px="14px" py="10px" data-testid="action">
                        <chakra.summary cursor="pointer" fontWeight="600" fontSize="14px">
                            {`${i + 1}. ${summaryOf(action)}`}
                        </chakra.summary>
                        <chakra.div mt="10px"><Described action={action} formatCoin={formatCoin} nameOf={nameOf} signerOf={signerOf} daoOf={daoOf} /></chakra.div>
                    </chakra.details>
                ))}
            </Flex>
            {raw && raw.length > 0 && (
                <chakra.details borderWidth="1px" borderColor="app.border" borderRadius="12px" px="14px" py="10px" data-testid="raw-messages">
                    <chakra.summary cursor="pointer" fontWeight="600" fontSize="14px">Raw messages (JSON)</chakra.summary>
                    <chakra.pre m="0" mt="10px" p="10px" fontSize="12px" bg="hg.inset" borderRadius="8px" overflowX="auto" data-testid="raw-messages-json">{JSON.stringify(raw, null, 2)}</chakra.pre>
                </chakra.details>
            )}
        </Panel>
    );
};

const SUMMARY: Record<MsgAction['type'], string> = {
    send: 'Send funds',
    update_config: 'Change the voting rules',
    update_metadata: metadataEntry.label,
    update_members: membersEntry.label,
    update_electorate: electorateEntry.label,
    nominate_admin: nominateEntry.label,
    withdraw_nomination: withdrawEntry.label,
    accept_admin: 'Accept the admin nomination',
    admin_execute: 'Run actions as a SubDAO',
    create_sub_dao: 'Create a SubDAO',
    token_change_admin: "Change a token's admin",
    token_mint: 'Mint tokens',
    token_burn: 'Burn tokens',
    token_set_metadata: "Change a token's metadata",
    other: 'Other action',
};

const summaryOf = (action: MsgAction): string => (action.type === 'other' ? action.title : action.type === 'nominate_admin' && action.toVoters ? `${nominateEntry.label} to its own voters` : SUMMARY[action.type]);
