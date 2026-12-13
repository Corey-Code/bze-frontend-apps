'use client';

import {useState, type ReactNode} from 'react';
import {Button, chakra, CloseButton, Dialog, Flex, Portal} from '@chakra-ui/react';
import {
    LuArrowUp, LuCode, LuGitBranchPlus, LuNetwork, LuPencil, LuPlus, LuSend, LuSlidersHorizontal, LuTrash2, LuUndo2, LuUserCheck, LuUserPlus, LuUsers, LuVote,
} from 'react-icons/lu';
import {hgVariant, Notice} from '@bze/bze-ui-kit';
import type {DaoCoin} from '@bze/bze-ui-kit';
import {composeAction, type ComposedAction} from '@/lib/actions/compose-action';
import {availableActions, findAction} from '@/lib/actions/registry';
import {ACCEPT_ID, NOMINATE_ID, WITHDRAW_ID} from '@/lib/actions/admin';
import {CREATE_SUB_DAO_ID, creationFeeText, treasurySpend} from '@/lib/actions/create-sub-dao';
import {CUSTOM_ID} from '@/lib/actions/custom';
import {ELECTORATE_ID} from '@/lib/actions/electorate';
import {MEMBERS_ID} from '@/lib/actions/members';
import {METADATA_ID} from '@/lib/actions/metadata';
import {PAY_ID} from '@/lib/actions/pay';
import {RULES_ID} from '@/lib/actions/rules';
import {innerKey, SUB_ADMIN_ID, SUB_EXECUTE_ID, type SubAdminMode} from '@/lib/actions/sub-dao';
import type {ActionContext, ActionDraft, ActionEntry, ActionFields} from '@/lib/actions/types';
import type {MsgAction} from '@/lib/proposal-describe';
import {cardDetail, isTokenAction, pickerSubtitle, tokenTitle, type CardTextContext, type Segment} from '@/lib/propose/composer-text';
import {shortAddress} from '@/lib/format';
import {tryDescribe} from '@/lib/propose/describe';
import {staleNominationText, type StaleNomination} from '@/lib/propose/relations';
import {Described} from '@/components/proposal/actions-panel';
import {TOKEN_ICONS} from '@/components/proposal/what-it-does';
import {ACTION_FORMS} from './action-forms';
import type {ActionsListProps} from './actions-list';
import {groupOf, OTHER_DAOS_GROUP, PICKER_GROUPS, pickerTestId, STALE_NOTE, SUB_IDS, SUBDAOS_GROUP} from './picker-groups';
import {Segmented} from './segmented';
import {SubDaoDialog} from './sub-dao-dialog';

const ICONS: Record<string, ReactNode> = {
    [PAY_ID]: <LuSend />,
    [CUSTOM_ID]: <LuCode />,
    [METADATA_ID]: <LuPencil />,
    [RULES_ID]: <LuSlidersHorizontal />,
    [MEMBERS_ID]: <LuUsers />,
    [ELECTORATE_ID]: <LuVote />,
    [NOMINATE_ID]: <LuUserPlus />,
    [WITHDRAW_ID]: <LuUndo2 />,
    [ACCEPT_ID]: <LuUserCheck />,
    [SUB_ADMIN_ID]: <LuNetwork />,
    [SUB_EXECUTE_ID]: <LuNetwork />,
    [CREATE_SUB_DAO_ID]: <LuGitBranchPlus />,
};

/** The boards' words for each entry: the picker row and the card title, and the form card's header. */
const COPY: Record<string, {title: string; hint?: string; form: string; tag?: string}> = {
    [PAY_ID]: {title: 'Pay from the treasury', hint: 'Send tokens the DAO holds to an address.', form: 'Pay from the treasury', tag: "cosmos.bank MsgSend from the DAO's address"},
    [CUSTOM_ID]: {title: 'Custom message (advanced)', hint: 'Any chain message, written as JSON, signed by the DAO.', form: 'Custom message'},
    [METADATA_ID]: {title: 'Rename or edit the description', form: 'Rename or edit the description', tag: 'MsgUpdateMetadata'},
    [RULES_ID]: {title: 'Change the voting rules', form: 'Change the voting rules', tag: 'MsgUpdateDaoConfig (whole config)'},
    [MEMBERS_ID]: {title: 'Add or remove members', form: 'Add or remove members', tag: 'MsgUpdateMembers · member lists only'},
    [ELECTORATE_ID]: {title: 'Change the voters', form: 'Change the voters', tag: 'MsgUpdateElectorate · Stakers DAOs only'},
    [NOMINATE_ID]: {title: 'Nominate an admin', form: 'Hand over this DAO', tag: 'Only while it governs itself'},
    [WITHDRAW_ID]: {title: 'Withdraw the admin nomination', form: 'Withdraw the admin nomination', tag: 'MsgWithdrawAdminNomination'},
    [ACCEPT_ID]: {title: 'Accept: become the admin of another DAO', form: 'Become the admin of another DAO', tag: 'MsgAcceptAdminNomination'},
    [CREATE_SUB_DAO_ID]: {title: 'Create a SubDAO', form: 'Create a SubDAO'},
};

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** What a DAO in this context is called: the DAO, a SubDAO or a nominating DAO, never a number. */
const daoNameIn = (ctx: ActionContext) => (id: string): string =>
    id === ctx.dao.id ? ctx.dao.name
        : ctx.subDaos?.find((s) => s.dao.id === id)?.dao.name ?? ctx.incoming?.find((d) => d.id === id)?.name ?? 'another DAO';

/** A card's title: the entry's words, the SubDAO or nominating DAO named, "As <SubDAO>: …" inside a SubDAO's list. */
function cardTitle(draft: ActionDraft, entry: ActionEntry, ctx: ActionContext, nested: boolean): string {
    const daoName = daoNameIn(ctx);
    if (draft.type === ACCEPT_ID && draft.fields.daoId) return `Become the admin of ${daoName(draft.fields.daoId)}`;
    if (SUB_IDS.includes(draft.type)) return `Manage ${draft.fields.daoId ? daoName(draft.fields.daoId) : 'a SubDAO'} (SubDAO)`;
    const title = COPY[draft.type]?.title ?? entry.label;
    return nested ? `As ${ctx.dao.name}: ${lowerFirst(title).replace('the treasury', 'its treasury')}` : title;
}

const IconTile = ({id, size = 36, soft = false, icon}: {id: string; size?: number; soft?: boolean; icon?: ReactNode}) => (
    <chakra.span
        flex="none" boxSize={`${size}px`} borderRadius="10px" display="inline-flex" alignItems="center" justifyContent="center"
        bgImage={soft ? undefined : 'app'} bg={soft ? 'app.subtle' : undefined} color={soft ? 'hg.link' : 'white'}
        css={{'& svg': {width: '18px', height: '18px'}}} aria-hidden
    >
        {icon ?? ICONS[id] ?? <LuCode />}
    </chakra.span>
);

const DetailLine = ({segments, testId}: {segments: Segment[]; testId?: string}) => (
    <chakra.span color="hg.text.secondary" overflowWrap="anywhere" data-testid={testId}>
        {segments.map((s, i) => (s.strong ? <strong key={i}>{s.text}</strong> : <span key={i}>{s.text}</span>))}
    </chakra.span>
);

const squareButton = {
    type: 'button',
    boxSize: '32px',
    borderRadius: '9px',
    borderWidth: '1px',
    borderColor: 'hg.hairline',
    bg: 'transparent',
    color: 'fg.muted',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    _hover: {color: 'hg.link', borderColor: 'app.border'},
    _disabled: {opacity: 0.35, cursor: 'default', _hover: {color: 'fg.muted', borderColor: 'hg.hairline'}},
    css: {'& svg': {width: '14px', height: '14px'}},
} as const;

interface CardProps {
    index: number;
    draft: ActionDraft;
    composed: ComposedAction | undefined;
    ctx: ActionContext;
    nested: boolean;
    formatCoin: (coin: DaoCoin) => string;
    text: CardTextContext;
    /** A form card is open: the list does not change under it. */
    locked: boolean;
    onMoveUp: () => void;
    onEdit: () => void;
    onRemove: () => void;
}

/** One numbered action of the list: icon, title, what the signed message does (read back), and Move up / Edit / Remove. */
const ActionCard = ({index, draft, composed, ctx, nested, formatCoin, text, locked, onMoveUp, onEdit, onRemove}: CardProps) => {
    const entry = findAction(draft.type);
    if (!entry) return null;
    const read = composed?.msg ? tryDescribe(composed.msg, ctx.dao, formatCoin, ctx.subDaos, ctx.ticker) : null;
    const action: MsgAction | null = read?.ok ? read.action : null;
    // a custom message the describers read as a token action: the proposal page's title and icon
    const token = draft.type === CUSTOM_ID && action && isTokenAction(action) ? action : null;
    const tokenText = token && tokenTitle(token, formatCoin, (a) => text.nameOf(a) ?? shortAddress(a));
    const error = composed?.error;
    const number = index + 1;

    return (
        <chakra.li listStyleType="none" display="flex" flexDirection={{base: 'column', md: 'row'}} gap={{base: '8px', md: '12px'}} alignItems={{base: 'stretch', md: 'center'}} data-testid="action-row">
            <Flex
                flex="1" minW="0" gap="14px" p="16px" borderRadius="14px" bg="hg.inset" borderWidth="1px"
                borderColor={error ? 'hg.danger/40' : 'app.muted'} data-invalid={error ? '' : undefined}
            >
                <chakra.span fontSize="12px" fontWeight="700" color="hg.text.faint" w="14px" pt="10px" flex="none">{number}</chakra.span>
                <IconTile id={draft.type} icon={token ? TOKEN_ICONS[token.type] : undefined} />
                <Flex direction="column" gap="4px" fontSize="14px" lineHeight="1.55" minW="0">
                    <chakra.strong fontSize="15px" data-testid="action-card-title">{tokenText ? (nested ? `As ${ctx.dao.name}: ${lowerFirst(tokenText)}` : tokenText) : cardTitle(draft, entry, ctx, nested)}</chakra.strong>
                    {action && !token && <DetailLine segments={cardDetail(action, text)} testId="action-preview" />}
                    {action?.type === 'create_sub_dao' && (
                        <chakra.span color="hg.text.faint" fontSize="13px" data-testid="sub-dao-run-by">
                            {`Run by ${ctx.dao.name}${ctx.runsNow ? ', not by you' : ''}${/[1-9]/.test(ctx.params.dao_creation_fee.amount) ? ` · ${creationFeeText(ctx)} fee from the treasury` : ''}`}
                        </chakra.span>
                    )}
                    {action?.type === 'admin_execute' && action.actions.length > 0 && (
                        <chakra.ol m="0" ps="18px" display="flex" flexDirection="column" gap="2px" fontSize="13px" data-testid="action-inner">
                            {action.actions.map((inner, i) => <li key={i}><DetailLine segments={cardDetail(inner, {...text, nameOf: () => undefined})} /></li>)}
                        </chakra.ol>
                    )}
                    {action?.type === 'other' && (
                        <chakra.details fontSize="12px" color="hg.text.faint">
                            <chakra.summary cursor="pointer">The message as JSON</chakra.summary>
                            <chakra.pre m="0" mt="6px" p="10px" bg="hg.card" borderRadius="10px" overflowX="auto" fontSize="12px" data-testid="action-json">{action.json}</chakra.pre>
                        </chakra.details>
                    )}
                    {token && (
                        <chakra.details fontSize="12px" color="hg.text.faint">
                            <chakra.summary cursor="pointer">The message as JSON</chakra.summary>
                            <chakra.pre m="0" mt="6px" p="10px" bg="hg.card" borderRadius="10px" overflowX="auto" fontSize="12px" data-testid="action-json">{String(draft.fields.json ?? '')}</chakra.pre>
                        </chakra.details>
                    )}
                    {read && !read.ok && <chakra.span color="hg.danger.text" role="alert" data-testid="action-unreadable">{`This message could not be read back: ${read.error}`}</chakra.span>}
                    {error && <chakra.span color="hg.danger.text" fontWeight="500" role="alert" data-testid="action-error">{error}</chakra.span>}
                    {composed?.warnings.map((w) => <chakra.span key={w} fontSize="13px" color="hg.warning.text" data-testid="action-warning">{w}</chakra.span>)}
                </Flex>
            </Flex>
            {/* board I5: a phone's cards have no buttons */}
            <Flex gap="4px" flex="none" alignSelf="center" display={{base: 'none', md: 'flex'}} data-testid="action-buttons">
                <chakra.button {...squareButton} disabled={locked || index === 0} onClick={onMoveUp} aria-label={`Move action ${number} up`} data-testid="action-move-up"><LuArrowUp aria-hidden /></chakra.button>
                {/* F7: accepting a nomination has nothing to fill in, so its card has no Edit */}
                {draft.type !== ACCEPT_ID && <chakra.button {...squareButton} disabled={locked} onClick={onEdit} aria-label={`Edit action ${number}`} data-testid="action-edit"><LuPencil aria-hidden /></chakra.button>}
                <chakra.button {...squareButton} disabled={locked} onClick={onRemove} aria-label={`Remove action ${number}`} data-testid="action-remove"><LuTrash2 aria-hidden /></chakra.button>
            </Flex>
        </chakra.li>
    );
};

/** The three (four with a pending nomination) ways to manage a SubDAO, each a draft of one of the two SubDAO entries. */
type SubWay = 'execute' | SubAdminMode;

const SUB_WAY_TEXT: Record<SubWay, string> = {
    execute: 'Run actions as it',
    nominate: 'Nominate a new admin',
    withdraw: 'Withdraw its nomination',
    voters: 'Hand it to its voters',
};

const subWayOf = (draft: ActionDraft): SubWay => (draft.type === SUB_EXECUTE_ID ? 'execute' : ((draft.fields.mode as SubAdminMode | undefined) ?? 'nominate'));

interface EditorProps {
    /** The label of the button that adds a new action at the top level. */
    commitLabel: string;
    /** The list's wording, handed on to a SubDAO's inner list. */
    wording: ActionsListProps['wording'];
    draft: ActionDraft;
    ctx: ActionContext;
    nested: boolean;
    editing: boolean;
    formatCoin: (coin: DaoCoin) => string;
    wallet: string | null;
    entries: ActionEntry[];
    onChange: (draft: ActionDraft) => void;
    onCancel: () => void;
    onCommit: () => void;
}

/** The form card of one action (board F2/F3): its header, its form, the problems, then Cancel / Add to proposal. */
const ActionEditor = ({commitLabel, wording, draft, ctx, nested, editing, formatCoin, wallet, entries, onChange, onCancel, onCommit}: EditorProps) => {
    const [tried, setTried] = useState(false);
    // a SubDAO's inner list with its own form card open: this card waits for it
    const [innerOpen, setInnerOpen] = useState(false);
    const entry = findAction(draft.type);
    const Form = ACTION_FORMS[draft.type];
    if (!entry || !Form) return null;

    const composed = composeAction(draft, ctx, findAction);
    // an untouched form is not an error yet; an attempt to add it is
    const dirty = tried || JSON.stringify(draft.fields) !== JSON.stringify(entry.initialFields(ctx));
    const sub = SUB_IDS.includes(draft.type) ? ctx.subDaos?.find((s) => s.dao.id === draft.fields.daoId) : undefined;
    const copy = COPY[draft.type];
    const title = sub ? `Manage ${sub.dao.name}` : copy?.form ?? entry.label;
    const tag = sub ? `${ctx.dao.name} is its admin` : copy?.tag;
    const read = draft.type === CUSTOM_ID && composed.msg && !composed.error ? tryDescribe(composed.msg, ctx.dao, formatCoin, ctx.subDaos, ctx.ticker) : null;
    const rules = draft.type === RULES_ID && composed.msg ? tryDescribe(composed.msg, ctx.dao, formatCoin, ctx.subDaos) : null;
    const changes = rules?.ok && rules.action.type === 'update_config' ? rules.action.changes : null;

    const ways: SubWay[] = sub ? [
        ...(entries.some((e) => e.id === SUB_EXECUTE_ID) ? ['execute' as const] : []),
        ...(entries.some((e) => e.id === SUB_ADMIN_ID) ? (['nominate', ...(sub.dao.pending_admin ? ['withdraw' as const] : []), 'voters'] as SubWay[]) : []),
    ] : [];
    const pickWay = (way: SubWay) => {
        if (!sub || way === subWayOf(draft)) return;
        const type = way === 'execute' ? SUB_EXECUTE_ID : SUB_ADMIN_ID;
        const initial = findAction(type)?.initialFields(ctx) ?? {};
        setInnerOpen(false);
        onChange({...draft, type, fields: way === 'execute' ? {...initial, daoId: sub.dao.id, inner: ''} : {...initial, daoId: sub.dao.id, mode: way}});
    };

    const commit = () => {
        setTried(true);
        if (!composed.error && !innerOpen) onCommit();
    };

    return (
        <chakra.section bg="hg.card" borderWidth="1px" borderColor="hg.hairline" borderRadius="16px" p={{base: '16px', md: '22px'}} display="flex" flexDirection="column" gap="16px" minW="0" data-testid="action-editor" aria-label={title}>
            <Flex gap="10px 16px" align="center" justify={copy?.tag || sub ? 'space-between' : 'flex-start'} wrap="wrap">
                <chakra.h2 m="0" fontSize="17px" fontWeight="700">{title}</chakra.h2>
                {draft.type === CUSTOM_ID
                    ? <chakra.span fontSize="12px" fontWeight="600" px="9px" py="3px" borderRadius="999px" color="hg.warning.text" bg="hg.warning/12" borderWidth="1px" borderColor="hg.warning/40" data-testid="advanced-pill">Advanced</chakra.span>
                    : tag && <chakra.span fontSize="12px" lineHeight="1.5" color="hg.text.faint">{tag}</chakra.span>}
            </Flex>
            {ways.length > 1 && (
                <Segmented
                    label={`Manage ${sub?.dao.name ?? 'the SubDAO'}`}
                    value={subWayOf(draft)}
                    onChange={pickWay}
                    options={ways.map((way) => ({value: way, label: SUB_WAY_TEXT[way], testId: `sub-way-${way}`}))}
                    testId="sub-ways"
                />
            )}
            <Form
                fields={draft.fields}
                onChange={(fields: ActionFields) => onChange({...draft, fields})}
                ctx={ctx}
                error={dirty ? composed.error : undefined}
                staged
                renderActions={(inner) => (
                    <StagedList drafts={inner.drafts} ctx={inner.ctx} maxActions={Number(inner.ctx.params.max_msgs_per_proposal)} formatCoin={formatCoin} onChange={inner.onChange} nested staged wallet={wallet} onEditing={setInnerOpen} wording={wording} />
                )}
            />
            {changes && (changes.length === 0
                ? <chakra.span fontSize="13px" color="hg.text.faint" data-testid="rules-diff-none">Nothing changes yet: these are today&apos;s rules.</chakra.span>
                : <RulesDiff changes={changes} />)}
            {composed.warnings.map((w) => <Notice key={w} status="warning"><span data-testid="action-warning">{w}</span></Notice>)}
            {read && (
                <Notice status={read.ok ? 'success' : 'danger'} title={read.ok ? 'Looks right' : 'This message could not be read back'}>
                    {read.ok
                        ? <chakra.span display="block" data-testid="action-decoded"><Described action={read.action} formatCoin={formatCoin} nameOf={(a) => (a === ctx.dao.address ? ctx.dao.name : undefined)} signerOf={(id) => ctx.subDaos?.find((s) => s.dao.id === id)?.dao.address} daoOf={(id) => (id === ctx.dao.id ? ctx.dao : ctx.subDaos?.find((s) => s.dao.id === id)?.dao)} /></chakra.span>
                        : <span role="alert">{read.error}</span>}
                </Notice>
            )}
            <Flex gap="8px" align="center" justify="flex-end" wrap="wrap">
                {innerOpen && <chakra.span fontSize="12px" color="hg.text.faint" me="auto" data-testid="action-commit-blocked">Add or cancel the open action above first.</chakra.span>}
                <Button variant="ghost" size="md" color="hg.link" onClick={onCancel} data-testid="action-cancel">Cancel</Button>
                <Button variant={hgVariant('primary')} size="md" disabled={innerOpen} onClick={commit} data-testid="action-commit">
                    {editing ? 'Save changes' : commitLabel}
                </Button>
            </Flex>
        </chakra.section>
    );
};

const cell = {px: '12px', py: '9px', borderTopWidth: '1px', borderColor: 'hg.divider'} as const;

/** Board F3's Setting / Now / After table: only the settings that change. */
const RulesDiff = ({changes}: {changes: {field: string; label: string; before: string | null; after: string}[]}) => (
    <chakra.div display="grid" gridTemplateColumns="1fr 1fr 1fr" fontSize="13px" borderRadius="12px" overflow="hidden" borderWidth="1px" borderColor="hg.hairline" data-testid="rules-diff">
        <chakra.span px="12px" py="9px" bg="hg.inset" fontWeight="700" color="fg.muted">Setting</chakra.span>
        <chakra.span px="12px" py="9px" bg="hg.inset" fontWeight="700" color="hg.text.secondary">Now</chakra.span>
        <chakra.span px="12px" py="9px" bg="hg.inset" fontWeight="700" color="hg.text.secondary">After</chakra.span>
        {changes.map((c) => (
            <chakra.div key={c.field} display="contents" data-testid="config-change">
                <chakra.span {...cell} color="fg.muted">{c.label}</chakra.span>
                <chakra.span {...cell} color="hg.text.secondary">{c.before ?? '—'}</chakra.span>
                <chakra.span {...cell} color="app.fg">{c.after}</chakra.span>
            </chakra.div>
        ))}
    </chakra.div>
);

const PickerRow = ({id, title, hint, testId, hintTestId, onClick, disabled, pill}: {id: string; title: string; hint?: string; testId: string; hintTestId?: string; onClick?: () => void; disabled?: boolean; pill?: string}) => (
    <chakra.button
        type="button" display="flex" gap="12px" alignItems="center" w="100%" px="12px" py="10px" borderRadius="12px" borderWidth="1px"
        borderColor="hg.hairline" bg="transparent" color="fg" textAlign="start" cursor={disabled ? 'not-allowed' : 'pointer'}
        opacity={disabled ? 0.5 : 1} _hover={disabled ? undefined : {borderColor: 'app.border', bg: 'hg.hoverFill'}}
        disabled={disabled} aria-disabled={disabled || undefined} onClick={onClick} data-testid={testId}
    >
        <IconTile id={id} size={34} soft />
        <Flex direction="column" gap="2px" minW="0">
            <Flex as="span" gap="8px" align="center" wrap="wrap">
                <chakra.strong fontSize="14px">{title}</chakra.strong>
                {pill && <chakra.span fontSize="12px" fontWeight="600" px="9px" py="3px" borderRadius="999px" color="hg.text.secondary" bg="hg.inset" borderWidth="1px" borderColor="hg.hairline" data-testid="stale-pill">{pill}</chakra.span>}
            </Flex>
            {hint && <chakra.span fontSize="12px" color="hg.text.faint" data-testid={hintTestId}>{hint}</chakra.span>}
        </Flex>
    </chakra.button>
);

const GroupTitle = ({children}: {children: ReactNode}) => (
    <chakra.span fontSize="12px" fontWeight="700" letterSpacing="0.12em" textTransform="uppercase" color="hg.text.faint">{children}</chakra.span>
);

interface PickerProps {
    open: boolean;
    onClose: () => void;
    ctx: ActionContext;
    entries: ActionEntry[];
    stale: StaleNomination[];
    onPick: (type: string, preset?: ActionFields) => void;
}

/** "Add an action" (board F2): only what applies to this DAO, grouped Basics · This DAO · SubDAOs · Other DAOs. */
const Picker = ({open, onClose, ctx, entries, stale, onPick}: PickerProps) => {
    const has = (id: string) => entries.some((e) => e.id === id);
    const subs = ctx.subDaos !== null && ctx.subDaos.length > 0 && SUB_IDS.some(has);
    const groups = PICKER_GROUPS.map((group, i) => ({group, list: entries.filter((e) => groupOf(e.id) === i && !(subs && SUB_IDS.includes(e.id)))}));

    const rows = (list: ActionEntry[]) => list.map((entry) => {
        if (entry.id === ACCEPT_ID && ctx.incoming) {
            return ctx.incoming.map((n) => (
                <PickerRow key={`${ACCEPT_ID}-${n.id}`} id={ACCEPT_ID} title={`Accept: become the admin of ${n.name}`} hint={`${n.name} nominated ${ctx.dao.name}.`} testId={`add-${ACCEPT_ID}-${n.id}`} onClick={() => onPick(ACCEPT_ID, {daoId: n.id})} />
            ));
        }
        if (entry.id === CREATE_SUB_DAO_ID) {
            return <PickerRow key={entry.id} id={entry.id} title="Create a SubDAO" hint={`A new DAO that ${ctx.dao.name} runs.`} testId={`add-${entry.id}`} onClick={() => onPick(entry.id)} />;
        }
        const copy = COPY[entry.id];
        return <PickerRow key={entry.id} id={entry.id} title={copy?.title ?? entry.label} hint={copy ? copy.hint : entry.description} testId={`add-${entry.id}`} onClick={() => onPick(entry.id)} />;
    });

    return (
        <Dialog.Root open={open} onOpenChange={(e) => { if (!e.open) onClose(); }} placement="center" scrollBehavior="inside" unmountOnExit>
            <Portal>
                <Dialog.Backdrop />
                <Dialog.Positioner>
                    <Dialog.Content maxW={{base: '92vw', md: '440px'}} bg="hg.card" borderWidth="1px" borderColor="hg.hairline" borderRadius="20px" boxShadow="0 40px 80px -30px rgba(0,0,0,0.9)" data-testid="action-picker">
                        <Dialog.Header pt="24px" px="24px" pb="0" pr="56px" flexDirection="column" alignItems="flex-start" gap="2px">
                            <Dialog.Title fontSize="19px" fontWeight="700">Add an action</Dialog.Title>
                            <chakra.span fontSize="13px" color="fg.muted" data-testid="picker-subtitle">{pickerSubtitle(ctx.dao)}</chakra.span>
                        </Dialog.Header>
                        <Dialog.Body px="24px" pt="16px" pb="24px" display="flex" flexDirection="column" gap="8px">
                            {groups.map(({group, list}) => {
                                const isOther = group.title === OTHER_DAOS_GROUP;
                                const groupStale = isOther ? stale : [];
                                const subRows = group.title === SUBDAOS_GROUP && subs ? ctx.subDaos ?? [] : [];
                                if (list.length + groupStale.length + subRows.length === 0) return null;
                                return (
                                    <Flex key={group.title} direction="column" gap="8px" data-testid={pickerTestId(group.title)}>
                                        <GroupTitle>{group.title}</GroupTitle>
                                        {isOther && (groupStale.length > 0 || has(ACCEPT_ID)) && <chakra.p m="0" fontSize="12px" color="hg.text.faint" data-testid="picker-stale-note">{STALE_NOTE}</chakra.p>}
                                        {rows(list)}
                                        {groupStale.map((s) => (
                                            <PickerRow key={s.dao.id} id={ACCEPT_ID} title={`Accept: become the admin of ${s.dao.name}`} hint={staleNominationText(s)} hintTestId="stale-nomination-text" testId={`stale-nomination-${s.dao.id}`} disabled pill="Stale" />
                                        ))}
                                        {subRows.map((s) => (
                                            <PickerRow key={s.dao.id} id={SUB_EXECUTE_ID} title={`Manage ${s.dao.name} (SubDAO)`} hint="Hand over, or run actions as it." testId={`manage-sub-dao-${s.dao.id}`}
                                                       onClick={() => (has(SUB_EXECUTE_ID) ? onPick(SUB_EXECUTE_ID, {daoId: s.dao.id, inner: ''}) : onPick(SUB_ADMIN_ID, {daoId: s.dao.id}))} />
                                        ))}
                                    </Flex>
                                );
                            })}
                        </Dialog.Body>
                        <Dialog.CloseTrigger asChild top="20px" insetEnd="18px">
                            <CloseButton size="sm" aria-label="Close" />
                        </Dialog.CloseTrigger>
                    </Dialog.Content>
                </Dialog.Positioner>
            </Portal>
        </Dialog.Root>
    );
};

/** The quick confirm of "Clear all" with two or more actions in the proposal. */
const ClearAllDialog = ({open, count, onKeep, onClear}: {open: boolean; count: number; onKeep: () => void; onClear: () => void}) => (
    <Dialog.Root open={open} onOpenChange={(e) => { if (!e.open) onKeep(); }} role="alertdialog" placement="center" unmountOnExit>
        <Portal>
            <Dialog.Backdrop />
            <Dialog.Positioner>
                <Dialog.Content maxW={{base: '92vw', md: '400px'}} bg="hg.card" borderWidth="1px" borderColor="hg.hairline" borderRadius="16px" data-testid="clear-all-confirm">
                    <Dialog.Header pt="22px" px="22px" pb="0">
                        <Dialog.Title fontSize="17px" fontWeight="700">{`Remove all ${count} actions?`}</Dialog.Title>
                    </Dialog.Header>
                    <Dialog.Body px="22px" pt="10px" pb="0">
                        <chakra.span fontSize="14px" color="fg.muted">The title and summary stay as they are.</chakra.span>
                    </Dialog.Body>
                    <Dialog.Footer px="22px" pt="16px" pb="22px" gap="8px">
                        <Button variant="ghost" color="hg.link" onClick={onKeep} data-testid="clear-all-keep">Keep them</Button>
                        <Button variant={hgVariant('danger')} onClick={onClear} data-testid="clear-all-confirm-button">Clear all</Button>
                    </Dialog.Footer>
                </Dialog.Content>
            </Dialog.Positioner>
        </Portal>
    </Dialog.Root>
);

const newKey = (): string => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/**
 * The composer's list of actions (boards F1–F3). Each action is a numbered card read back from its signed
 * message; adding or editing opens one form card, and only "Add to proposal" puts it in the list (Cancel
 * leaves the list as it was). A nested list (the actions run as a SubDAO) works the same inside its form.
 */
export const StagedList = ({drafts, composed: given, ctx, maxActions, formatCoin, onChange, nested = false, staleNominations = [], wallet = null, onEditing, wording}: ActionsListProps) => {
    const hint = wording?.hint ?? null;
    // a proposal's list (the admin console has no header): an empty list is a text proposal, and says so
    const proposal = !nested && wording?.header !== false;
    const [picking, setPicking] = useState(false);
    const [editor, setEditorState] = useState<{draft: ActionDraft; index: number | null} | null>(null);
    // the page is told whether a form card is open (an action not added yet must not be left out silently)
    const setEditor = (next: {draft: ActionDraft; index: number | null} | null) => {
        if ((next === null) !== (editor === null)) onEditing?.(next !== null);
        setEditorState(next);
    };
    const entries = availableActions(ctx.dao, ctx);
    const composed = given ?? drafts.map((draft) => composeAction(draft, ctx, findAction));
    const full = drafts.length >= maxActions;
    const text: CardTextContext = {
        formatCoin,
        wallet,
        nameOf: (a) => (a === ctx.dao.address ? ctx.dao.name : undefined),
        daoName: daoNameIn(ctx),
    };

    const nextKey = () => (nested ? innerKey(1 + Math.max(-1, ...drafts.map((d) => Number(d.key.replace('inner', '')) || 0))) : newKey());
    const pick = (type: string, preset: ActionFields = {}) => {
        const entry = findAction(type);
        if (!entry) return;
        setPicking(false);
        // F7: an accept picked for one nomination has nothing to fill in: its card joins the list at once
        if (type === ACCEPT_ID && preset.daoId) {
            onChange([...drafts, {key: nextKey(), type, fields: {...entry.initialFields(ctx), ...preset}}]);
            return;
        }
        setEditor({draft: {key: nextKey(), type, fields: {...entry.initialFields(ctx), ...preset}}, index: null});
    };
    const commitDraft = (draft: ActionDraft) => {
        if (!editor) return;
        if (editor.index === null) onChange([...drafts, draft]);
        else onChange(drafts.map((d, i) => (i === editor.index ? draft : d)));
        setEditor(null);
    };
    const commit = () => {
        if (editor) commitDraft(editor.draft);
    };
    // "Create a SubDAO" is a five-step wizard: it opens in a dialog over the list instead of a form card
    const wizard = editor?.draft.type === CREATE_SUB_DAO_ID ? editor : null;
    const spentByOthers = () => treasurySpend(
        composed.flatMap((c, i) => (c.msg && (wizard?.index === null || i !== wizard?.index) ? [c.msg] : [])),
        ctx,
    );
    // "Clear all": one action goes at once, like its own Remove; two or more ask first
    // the count is kept from the click, so the dialog's title does not change while it closes
    const [confirmingClear, setConfirmingClear] = useState<number | null>(null);
    const clearAll = () => {
        if (drafts.length >= 2) setConfirmingClear(drafts.length);
        else onChange([]);
    };
    const moveUp = (index: number) => {
        const next = [...drafts];
        [next[index - 1], next[index]] = [next[index], next[index - 1]];
        onChange(next);
    };

    const editorCard = editor && !wizard && (
        <ActionEditor
            key={editor.draft.key}
            draft={editor.draft}
            ctx={ctx}
            nested={nested}
            commitLabel={nested ? wording?.nestedCommit ?? 'Add to the list' : wording?.commit ?? 'Add to proposal'}
            wording={wording}
            editing={editor.index !== null}
            formatCoin={formatCoin}
            wallet={wallet}
            entries={entries}
            onChange={(draft) => setEditor({...editor, draft})}
            onCancel={() => setEditor(null)}
            onCommit={commit}
        />
    );

    return (
        <Flex direction="column" gap="12px" minW="0" data-testid={nested ? 'nested-actions' : 'actions-editor'}>
            {proposal && (
                <Flex gap="12px" align="center" justify="space-between" minH="32px">
                    <chakra.span fontSize="14px" fontWeight="600" data-testid="actions-header">Actions</chakra.span>
                    {/* hidden while a form card is open: its place in the list would point at nothing */}
                    {drafts.length > 0 && !editor && (
                        <Button variant="ghost" size="sm" color="hg.link" onClick={clearAll} data-testid="actions-clear-all">
                            <LuTrash2 aria-hidden />Clear all
                        </Button>
                    )}
                </Flex>
            )}
            {nested && drafts.length === 0 && !editor && <chakra.span fontSize="13px" color="hg.text.faint" data-testid="no-inner-actions">{wording?.nestedEmpty?.(ctx.dao.name) ?? `No actions yet: add what ${ctx.dao.name} does, in order.`}</chakra.span>}
            {drafts.length > 0 && (
                <chakra.ol m="0" p="0" display="flex" flexDirection="column" gap="12px">
                    {drafts.map((draft, i) => (editor?.index === i && !wizard
                        ? <chakra.li key={draft.key} listStyleType="none">{editorCard}</chakra.li>
                        : (
                            <ActionCard
                                key={draft.key}
                                index={i}
                                draft={draft}
                                composed={composed.find((c) => c.key === draft.key)}
                                ctx={ctx}
                                nested={nested}
                                formatCoin={formatCoin}
                                text={text}
                                locked={editor !== null}
                                onMoveUp={() => moveUp(i)}
                                onEdit={() => setEditor({draft, index: i})}
                                onRemove={() => onChange(drafts.filter((x) => x.key !== draft.key))}
                            />
                        )))}
                </chakra.ol>
            )}
            {editor?.index === null && editorCard}
            {wizard && (
                <SubDaoDialog
                    key={wizard.draft.key}
                    ctx={ctx}
                    fields={wizard.draft.fields}
                    otherSpend={spentByOthers()}
                    addLabel={wizard.index !== null ? 'Save changes' : nested ? wording?.nestedCommit ?? 'Add to the list' : wording?.commit ?? 'Add to proposal'}
                    onAdd={(fields) => commitDraft({...wizard.draft, fields})}
                    onClose={() => setEditor(null)}
                />
            )}
            {proposal && drafts.length === 0 && !editor && (
                <chakra.span fontSize="13px" lineHeight="1.5" color="hg.text.faint" data-testid="no-actions">No actions: if it passes, nothing runs. Add an action to make it do something.</chakra.span>
            )}
            {!editor && !full && (
                <Flex gap="12px" align="center" wrap="wrap">
                    <Button variant={hgVariant('secondary')} size="md" w={{base: nested ? 'auto' : '100%', md: 'auto'}} onClick={() => setPicking(true)} data-testid="add-action">
                        <LuPlus aria-hidden />Add an action
                    </Button>
                    {!nested && hint && <chakra.span fontSize="12px" lineHeight="1.5" color="hg.text.faint" display={{base: 'none', md: 'inline'}} data-testid="actions-hint">{hint}</chakra.span>}
                </Flex>
            )}
            {full && !editor && <chakra.span fontSize="13px" color="hg.text.faint" data-testid="actions-full">{wording?.full?.(maxActions) ?? `A proposal can run at most ${maxActions} actions.`}</chakra.span>}
            <ClearAllDialog open={confirmingClear !== null} count={confirmingClear ?? 0} onKeep={() => setConfirmingClear(null)} onClear={() => { setConfirmingClear(null); onChange([]); }} />
            <Picker
                open={picking}
                onClose={() => setPicking(false)}
                ctx={ctx}
                entries={entries}
                stale={staleNominations}
                onPick={pick}
            />
        </Flex>
    );
};
