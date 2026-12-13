'use client';

import type {ReactNode} from 'react';
import NextLink from 'next/link';
import {chakra, Flex} from '@chakra-ui/react';
import {LuCode, LuCoins, LuCrown, LuFlame, LuGitBranchPlus, LuKeyRound, LuNetwork, LuPencil, LuSlidersHorizontal, LuTag, LuUndo2, LuUserCheck, LuUsers, LuVote, LuWallet} from 'react-icons/lu';
import type {DaoCoin, DaoProposalStatus} from '@bze/bze-ui-kit';
import {AddressLine} from '@/components/dao/page/panel';
import {PlainText} from '@/components/ui/plain-text';
import {nominateEntry, withdrawEntry} from '@/lib/actions/admin';
import {electorateEntry} from '@/lib/actions/electorate';
import {membersEntry} from '@/lib/actions/members';
import {metadataEntry} from '@/lib/actions/metadata';
import {daoTabHref} from '@/lib/dao-tabs';
import type {StaleAccept} from '@/lib/proposal-accept';
import {subDaoSummary, type MsgAction} from '@/lib/proposal-describe';
import {acceptLine, TOKEN_RENOUNCE_NOTE, tokenTitle, type TokenAction} from '@/lib/propose/composer-text';
import {Caption, Card, Pill} from './ui';
import {truncateAddress} from '@bze/bze-ui-kit';

/** What is known of a DAO a message names by its number. */
export interface DaoRef {
    name?: string;
    address?: string;
}

interface Ctx {
    formatCoin: (coin: DaoCoin) => string;
    nameOf: (address: string) => string | undefined;
    daoOf: (daoId: string) => DaoRef | undefined;
    /**
     * The DAO's members now, for "Members after" (used only while the proposal votes: once it ran, the list
     * already holds its changes); null for a stake DAO or when unknown.
     */
    memberCount: number | null;
}

/** What became of the SubDAOs a proposal creates (board F6), in the order of its "Create a SubDAO" actions. */
export interface SubDaoOutcome {
    /** `executed`: the actions ran; `failed`: it passed but they did not run (yet); `pending`: not settled. */
    state: 'pending' | 'executed' | 'failed';
    /** The new DAOs, one per create action, once they ran: null where it could not be found (no link then). */
    created?: ({id: string} | null)[];
    /** "50,000 BZE from the treasury; it is burned"; null when the chain's params could not be read. */
    fee: string | null;
}

/** A DAO by name, else its account, else its number: a voter can always tell which one it is. */
const daoLabel = (daoId: string, {daoOf, nameOf}: Ctx): string => {
    const ref = daoOf(daoId);
    if (ref?.name) return ref.name;
    if (ref?.address) return nameOf(ref.address) ?? truncateAddress(ref.address);
    return `DAO ${daoId}`;
};

/** The token actions' icons, also on the composer's cards of a custom message the describers read as one. */
export const TOKEN_ICONS: Record<TokenAction['type'], ReactNode> = {
    token_change_admin: <LuKeyRound size={18} />,
    token_mint: <LuCoins size={18} />,
    token_burn: <LuFlame size={18} />,
    token_set_metadata: <LuTag size={18} />,
};

const ICONS: Record<MsgAction['type'], ReactNode> = {
    send: <LuWallet size={18} />,
    update_config: <LuSlidersHorizontal size={18} />,
    update_metadata: <LuPencil size={18} />,
    update_members: <LuUsers size={18} />,
    update_electorate: <LuVote size={18} />,
    nominate_admin: <LuCrown size={18} />,
    withdraw_nomination: <LuUndo2 size={18} />,
    accept_admin: <LuUserCheck size={18} />,
    admin_execute: <LuNetwork size={18} />,
    create_sub_dao: <LuGitBranchPlus size={18} />,
    ...TOKEN_ICONS,
    other: <LuCode size={18} />,
};

/** The card's bold title: the action's one name (the registry's `label`), with who it is about where that helps. */
function titleOf(action: MsgAction, ctx: Ctx): string {
    switch (action.type) {
        case 'send':
            if (action.fromDao) return 'Pay from the treasury';
            return action.subDao ? `Pay from the treasury of ${daoLabel(action.subDao, ctx)}` : 'Send funds from another account';
        case 'update_config': return 'Change the voting rules';
        case 'update_metadata': return metadataEntry.label;
        case 'update_members': return membersEntry.label;
        case 'update_electorate': return electorateEntry.label;
        case 'nominate_admin': {
            const of = action.daoId ? ` of ${daoLabel(action.daoId, ctx)}` : '';
            if (action.toVoters) return `${nominateEntry.label}${of} to its own voters`;
            return action.nominee ? `${nominateEntry.label}${of} to ${ctx.nameOf(action.nominee) ?? truncateAddress(action.nominee)}` : `${nominateEntry.label}${of}`;
        }
        case 'withdraw_nomination': return `${withdrawEntry.label}${action.daoId ? ` of ${daoLabel(action.daoId, ctx)}` : ''}`;
        case 'accept_admin': return `Become the admin of ${daoLabel(action.daoId, ctx)}`;
        case 'admin_execute': return `Run ${action.actions.length === 1 ? 'an action' : `${action.actions.length} actions`} as the SubDAO ${daoLabel(action.daoId, ctx)}`;
        case 'create_sub_dao': return `Creates SubDAO ${action.name}`;
        case 'token_change_admin': case 'token_mint': case 'token_burn': case 'token_set_metadata':
            return tokenTitle(action, ctx.formatCoin, (a) => ctx.nameOf(a) ?? truncateAddress(a));
        case 'other': return action.title;
    }
}

/** What an action does, in a few words for a sentence ("bze1r9…n4ex becomes a member", "2,000 BZE goes to bze1mm…d3sk"); its title otherwise. */
function effectOf(action: MsgAction, ctx: Ctx): string {
    const who = (a: string) => ctx.nameOf(a) ?? truncateAddress(a);
    if (action.type === 'send' && action.amount.length > 0) return `${action.amount.map(ctx.formatCoin).join(', ')} goes to ${who(action.to)}`;
    if (action.type === 'update_members' && action.add.length === 1 && action.remove.length === 0) return `${who(action.add[0])} becomes a member`;
    if (action.type === 'update_members' && action.remove.length === 1 && action.add.length === 0) return `${who(action.remove[0])} stops being a member`;
    return titleOf(action, ctx);
}

/** The effect of every action, in order: what passing the proposal does, for the vote-and-settle dialog. */
export const actionEffects = (actions: MsgAction[], ctx: Omit<Ctx, 'memberCount'>): string[] => actions.map((a) => effectOf(a, {...ctx, memberCount: null}));

const Addresses = ({list, ctx}: {list: string[]; ctx: Ctx}) => (
    <Flex direction="column" gap="2px">{list.map((a) => <AddressLine key={a} address={a} name={ctx.nameOf(a)} />)}</Flex>
);

/** "Creates SubDAO <name>" before it runs; "Created SubDAO <name>" (the name linking to the new DAO) and Done after; Not run when it failed. */
function SubDaoTitle({action, outcome, created}: {action: Extract<MsgAction, {type: 'create_sub_dao'}>; outcome: SubDaoOutcome | undefined; created: {id: string} | null | undefined}) {
    if (outcome?.state === 'executed') {
        return (
            <Flex gap="8px" align="center" wrap="wrap">
                <chakra.strong fontSize="15px" color="fg" data-testid="action-title">
                    {'Created SubDAO '}
                    {created
                        ? <chakra.a asChild color="hg.link" _hover={{color: 'hg.link.hover'}}><NextLink href={`/dao/${created.id}`} data-testid="created-sub-dao-link">{action.name}</NextLink></chakra.a>
                        : action.name}
                </chakra.strong>
                <Pill tone="success" testId="sub-dao-done">Done</Pill>
            </Flex>
        );
    }
    return (
        <Flex gap="8px" align="center" wrap="wrap">
            <chakra.strong fontSize="15px" color="fg" data-testid="action-title">{`Creates SubDAO ${action.name}`}</chakra.strong>
            {outcome?.state === 'failed' && <Pill tone="danger" testId="sub-dao-not-run">Not run</Pill>}
        </Flex>
    );
}

/** What the action does, under its title. */
function Body({action, ctx, after = null, outcome, created}: {
    action: MsgAction;
    ctx: Ctx;
    /** The members after this action (this DAO's own changes only). */
    after?: number | null;
    outcome?: SubDaoOutcome;
    /** The new DAO of a "Create a SubDAO" action, once it ran. */
    created?: {id: string} | null;
}) {
    switch (action.type) {
        case 'send':
            return (
                <Flex as="span" direction="column" gap="2px">
                    <chakra.span display="inline-flex" alignItems="center" gap="6px" flexWrap="wrap">
                        <strong>{action.amount.map(ctx.formatCoin).join(', ') || 'nothing'}</strong>
                        <span>to</span>
                        <AddressLine address={action.to} name={ctx.nameOf(action.to)} />
                    </chakra.span>
                    {!action.fromDao && !action.subDao && action.from && <span>{"Paid from an account other than the DAO's own: the proposal cannot spend it."}</span>}
                </Flex>
            );
        case 'update_config':
            return (
                <Flex as="span" direction="column" gap="2px">
                    {action.unchanged && <span>It sets the same rules the DAO had when the proposal was submitted.</span>}
                    <chakra.ul m="0" ps="18px" display="flex" flexDirection="column" gap="2px">
                        {action.changes.map((c) => (
                            <chakra.li key={c.field} data-testid="config-change">
                                <chakra.span fontWeight="600" color="fg">{c.label}</chakra.span>
                                {c.before !== null ? `: ${c.before} → ` : ': '}
                                <span>{c.after}</span>
                            </chakra.li>
                        ))}
                    </chakra.ul>
                </Flex>
            );
        case 'update_metadata':
            return (
                <Flex direction="column" gap="2px">
                    <span>Name: <strong>{action.name}</strong></span>
                    {action.description && <PlainText text={action.description} color="hg.text.secondary" />}
                </Flex>
            );
        case 'update_members': {
            return (
                <Flex as="span" direction="column" gap="4px">
                    {action.add.length > 0 && <><span>{`Add ${action.add.length === 1 ? 'this account' : `${action.add.length} accounts`}:`}</span><Addresses list={action.add} ctx={ctx} /></>}
                    {action.remove.length > 0 && <><span>{`Remove ${action.remove.length === 1 ? 'this account' : `${action.remove.length} accounts`}:`}</span><Addresses list={action.remove} ctx={ctx} /></>}
                    <span>
                        {after !== null && `Members after: ${after}. `}
                        {action.add.length > 0 && "They can vote on proposals submitted after the block they're added in."}
                    </span>
                </Flex>
            );
        }
        case 'update_electorate':
            return (
                <span>
                    {action.srIds.length === 0 && !action.drDenom
                        ? 'No sources: nobody would be able to vote.'
                        : [...action.srIds.map((id) => `Staking reward ${Number(id) || id}`), ...(action.drDenom ? [`Denom Reward of ${action.drDenom}`] : [])].join(', ')}
                </span>
            );
        case 'nominate_admin':
            return action.toVoters
                ? <span>The admin steps down and no outside account controls it.</span>
                : <Flex as="span" direction="column" gap="2px"><span>They have to accept before they become the admin.</span><AddressLine address={action.nominee} name={ctx.nameOf(action.nominee)} /></Flex>;
        case 'withdraw_nomination':
            return <span>The nominee can no longer accept.</span>;
        case 'accept_admin':
            return <span>{acceptLine(ctx.nameOf(action.nominee) ?? truncateAddress(action.nominee), daoLabel(action.daoId, ctx))}</span>;
        case 'admin_execute':
            return (
                <Flex direction="column" gap="10px" ps="12px" borderStartWidth="2px" borderColor="hg.lineStrong">
                    {action.actions.map((inner, i) => (
                        <Flex key={i} direction="column" gap="2px">
                            <chakra.strong color="fg">{titleOf(inner, ctx)}</chakra.strong>
                            <Body action={inner} ctx={ctx} />
                        </Flex>
                    ))}
                </Flex>
            );
        case 'create_sub_dao': {
            const parent = ctx.nameOf(action.parent) ?? truncateAddress(action.parent);
            if (outcome?.state === 'executed') {
                return (
                    <span data-testid="sub-dao-created">{created ? `Now listed under SubDAOs on ${parent}'s Overview.` : `Find it under SubDAOs on ${parent}'s Overview.`}</span>
                );
            }
            return (
                <Flex as="span" direction="column" gap="2px">
                    <span data-testid="sub-dao-summary">{`${subDaoSummary(action)} · run by ${parent}`}</span>
                    {outcome?.fee && <span data-testid="sub-dao-fee">{`Fee: ${outcome.fee}`}</span>}
                </Flex>
            );
        }
        case 'token_change_admin':
            return action.newAdmin
                ? <Flex as="span" direction="column" gap="2px"><span>{`The admin rights of ${action.token} go to:`}</span><AddressLine address={action.newAdmin} name={ctx.nameOf(action.newAdmin)} /></Flex>
                : <span>{TOKEN_RENOUNCE_NOTE}</span>;
        case 'token_mint':
            return <Flex as="span" gap="6px" align="center" wrap="wrap"><span>The new tokens go to</span><AddressLine address={action.to} name={ctx.nameOf(action.to)} /></Flex>;
        case 'token_burn':
            return <Flex as="span" gap="6px" align="center" wrap="wrap"><span>Burned from the balance of</span><AddressLine address={action.from} name={ctx.nameOf(action.from)} /></Flex>;
        case 'token_set_metadata':
            return (
                <Flex direction="column" gap="2px" minW="0">
                    <span>{"It replaces the token's whole metadata with:"}</span>
                    {action.name && <span>Name: <strong>{action.name}</strong></span>}
                    {action.symbol && <span>Symbol: <strong>{action.symbol}</strong></span>}
                    {action.uri && <chakra.span overflowWrap="anywhere">URI: {action.uri}</chakra.span>}
                    {action.description && <PlainText text={action.description} color="hg.text.secondary" />}
                </Flex>
            );
        case 'other':
            return (
                <Flex direction="column" gap="6px" minW="0">
                    <chakra.code fontSize="12px" overflowWrap="anywhere">{action.typeUrl}</chakra.code>
                    <chakra.pre m="0" p="10px" fontSize="12px" fontFamily="mono" bg="hg.card" borderRadius="8px" overflowX="auto" data-testid="action-raw">{action.json}</chakra.pre>
                </Flex>
            );
    }
}

/**
 * F7's accept card: "Become the admin of <X>" with its one line before it runs; "Became the admin of <X>"
 * (linked, Done) once it ran; with a Stale pill when the nomination went out of date and it cannot run.
 */
const AcceptCard = ({action, ctx, executed, stale}: {action: Extract<MsgAction, {type: 'accept_admin'}>; ctx: Ctx; executed: boolean; stale: StaleAccept | undefined}) => {
    const nominating = daoLabel(action.daoId, ctx);
    const nominee = ctx.nameOf(action.nominee) ?? truncateAddress(action.nominee);
    if (executed) {
        return (
            <>
                <Flex gap="8px" align="center" wrap="wrap">
                    <chakra.strong fontSize="15px" color="fg" data-testid="action-title">
                        {'Became the admin of '}
                        <chakra.a asChild color="hg.link" textDecoration="none" _hover={{color: 'hg.link.hover'}}>
                            <NextLink href={daoTabHref(action.daoId)} data-testid="accept-dao-link">{nominating}</NextLink>
                        </chakra.a>
                    </chakra.strong>
                    <Pill tone="success" testId="accept-done">Done</Pill>
                </Flex>
                <span data-testid="accept-line">{`${nominating} is now a SubDAO of ${nominee}.`}</span>
            </>
        );
    }
    return (
        <>
            <Flex gap="8px" align="center" wrap="wrap">
                <chakra.strong fontSize="15px" color="fg" data-testid="action-title">{`Become the admin of ${nominating}`}</chakra.strong>
                {stale && <Pill tone="neutral" testId="accept-stale">Stale</Pill>}
            </Flex>
            <span data-testid="accept-line">{stale ? `${nominee}'s proposals would act for ${nominating}, its treasury included.` : acceptLine(nominee, nominating)}</span>
        </>
    );
};

interface Props extends Ctx {
    actions: MsgAction[];
    /** The proposal ran its actions (EXECUTED): the cards say what they did. */
    executed?: boolean;
    /** The accept actions whose nomination went out of date, by the nominating DAO's id. */
    staleAccepts?: ReadonlyMap<string, StaleAccept>;
    /** What became of the SubDAOs the proposal creates; left out when it creates none. */
    subDaos?: SubDaoOutcome;
    /** The proposal's messages as the chain holds them, shown as one JSON list under the cards. */
    raw: readonly unknown[];
    /** Still voting: only then does today's member list tell the members after it runs. */
    voting: boolean;
    /** The proposal's status: the card's heading follows it. */
    status: DaoProposalStatus;
}

/** The card's heading: what the actions do, did, tried to do or would have done. */
function headingOf(status: DaoProposalStatus): string {
    switch (status) {
        case 'VOTING': return 'What it does if it passes';
        case 'EXECUTED': return 'What it did';
        case 'EXECUTION_FAILED': return 'What it tried to do';
        default: return 'What it would have done';
    }
}

/** The members after each action, in order: every members change of this DAO counts from the one before it. */
function membersAfter(actions: MsgAction[], start: number | null): (number | null)[] {
    let count = start;
    return actions.map((a) => {
        if (a.type !== 'update_members' || count === null) return null;
        count = Math.max(0, count + a.add.length - a.remove.length);
        return count;
    });
}

/** E2, the actions card (its heading follows the status, `headingOf`): one numbered card per message, in order, then every message as raw JSON. */
export const WhatItDoes = ({actions, raw, voting, status, executed = false, staleAccepts, subDaos, ...ctx}: Props) => {
    const after = membersAfter(actions, voting ? ctx.memberCount : null);
    // the n-th "Create a SubDAO" action created the n-th new DAO
    const createIndex = actions.map((a, i) => actions.slice(0, i).filter((b) => b.type === 'create_sub_dao').length);
    return (
    <Card id="actions" title={headingOf(status)} aside={actions.length > 0 ? <Caption>Run as the DAO, in this order, in the settle transaction</Caption> : undefined} testId="actions-panel" gap="12px">
        {actions.length === 0 && <chakra.p m="0" fontSize="14px" color="hg.text.secondary" data-testid="text-only">{"This is a text-only proposal: it asks for no action. Passing it only records the DAO's decision."}</chakra.p>}
        {actions.map((action, i) => (
            <Flex key={i} gap="14px" p="16px" borderRadius="14px" bg="hg.inset" borderWidth="1px" borderColor="hg.accent/22" data-testid="action">
                <chakra.span fontSize="12px" fontWeight="700" color="hg.text.faint" w="14px" pt="10px" flex="none">{i + 1}</chakra.span>
                <chakra.span boxSize="36px" flex="none" borderRadius="10px" bgImage="app" color="white" display="inline-flex" alignItems="center" justifyContent="center" aria-hidden>
                    {ICONS[action.type]}
                </chakra.span>
                <Flex direction="column" gap="4px" fontSize="14px" lineHeight="1.55" minW="0" flex="1" color="hg.text.secondary">
                    {action.type === 'accept_admin'
                        ? <AcceptCard action={action} ctx={ctx} executed={executed} stale={staleAccepts?.get(action.daoId)} />
                        : (
                            <>
                                {action.type === 'create_sub_dao'
                                    ? <SubDaoTitle action={action} outcome={subDaos} created={subDaos?.created?.[createIndex[i]]} />
                                    : <chakra.strong fontSize="15px" color="fg" data-testid="action-title">{titleOf(action, ctx)}</chakra.strong>}
                                <Body action={action} ctx={ctx} after={after[i]} outcome={subDaos} created={subDaos?.created?.[createIndex[i]]} />
                            </>
                        )}
                </Flex>
            </Flex>
        ))}
        {raw.length > 0 && (
            <details data-testid="raw-messages">
                <chakra.summary cursor="pointer" fontSize="13px" fontWeight="600" color="hg.link">Raw messages (JSON)</chakra.summary>
                <chakra.pre m="0" mt="10px" p="14px" borderRadius="12px" bg="hg.inset" fontFamily="mono" fontSize="12px" fontWeight="500" color="hg.text.secondary" whiteSpace="pre-wrap" overflowWrap="anywhere" data-testid="raw-messages-json">
                    {JSON.stringify(raw, null, 2)}
                </chakra.pre>
            </details>
        )}
    </Card>
    );
};
