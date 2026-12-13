'use client';

import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import type {EncodeObject} from '@bze/bzejs/types';
import {Button, chakra, Flex} from '@chakra-ui/react';
import {useChain} from '@interchain-kit/react';
import {getChainName, getExplorerTxURL} from '../../constants/chain';
import {getChainNativeAssetDenom} from '../../constants/assets';
import {Dao, DaoCoin, DaoParams} from '../../types/dao';
import {DaoModuleNotSupportedError, getDaoByAddress, getDaoParams} from '../../query/dao';
import {getDaoStakeSources, getTxEvents, getTxLanding, type TxLanding} from '../../query/dao_sources';
import {useAssets} from '../../hooks/useAssets';
import {useCoinOptions} from '../../hooks/useCoinOptions';
import {useBalance, useBalances} from '../../hooks/useBalances';
import {useBZETx} from '../../hooks/useTx';
import {useCreateDao} from '../../hooks/useCreateDao';
import {useFeeEstimate} from '../../hooks/useFeeEstimate';
import {useGasFeeEstimate} from '../../hooks/useGasFeeEstimate';
import {useTxFeeDenom} from '../../hooks/useTxFeeDenom';
import {FeeEstimateRow} from '../fee-estimate';
import {canAffordTx} from '../../utils/gas_fee';
import {prettyAmount, uAmountToBigNumberAmount} from '../../utils/amount';
import {DaoCreated, FetchTxEvents} from '../../utils/dao/created';
import {plural} from '../../utils/plural';
import {textCount} from '../../utils/text-count';
import {DAO_MAX_DESCRIPTION_BYTES, DAO_MAX_NAME_BYTES} from '../../utils/dao/validate';
import BigNumber from 'bignumber.js';
import {buildCreateDaoMsg} from '../../utils/dao/msgs';
import {
    adminOf,
    buildCreateDaoFromDraft,
    CREATE_DAO_STEPS,
    CREATE_SUBDAO_STEPS,
    CreateDaoArgs,
    CreateDaoContext,
    CreateDaoDraft,
    CreateDaoLocked,
    CreateDaoPreset,
    CreateDaoStep,
    daoCreationFeeText,
    daoSupplyOf,
    daoFeeDestinationTail,
    daoFeeDestinationText,
    describeProposalMoney,
    freeProposalsWarning,
    withPresetDeposit,
    initialDraft,
    initialSubDaoDraft,
    isRulesEdited,
    memberRows,
    presetRules,
    restoreDraft,
    rulesFieldErrorCount,
    rulesPresetLabel,
    rulesSentence,
    rulesToConfig,
    stakingDenomOf,
    subDaoArgsFromDraft,
    subDaoHasNoVoters,
    validateCreateDaoStep,
    validateSubDaoStep,
    validMembers,
    withFilledRules,
    withoutVotersDeposit,
} from '../../utils/dao/create';
import {
    DaoStakeSource,
    daoSourceRows,
    summarizeDaoElectorate,
    toggleDaoSource,
} from '../../utils/dao/create-sources';
import {hgVariant} from '../../theme/variants';
import {Notice, PageState} from '../hive-glow/status';
import {Shimmer} from '../hive-glow/cards';
import {InfoTip} from '../info-tip';
import {DaoVotersChoice, WizardBackButton, WizardChoiceCard, WizardStep} from '../wizard-steps';
import {Field, TextArea, TextInput} from './dao-form-parts';
import {DaoRulesForm} from './dao-rules-form';
import {DaoNameField, type DaoNameSearch} from './dao-name-field';
import {DaoSourcePicker} from './dao-source-picker';

/** What the flow reads from the chain. Every part can be swapped (tests, another host). */
export interface CreateDaoServices {
    getParams: () => Promise<DaoParams>;
    getSources: () => Promise<DaoStakeSource[]>;
    /** The DAO that owns an address (null when none), to name a DAO admin. */
    getDaoByAddress: (address: string) => Promise<Dao | null>;
    fetchTxEvents: FetchTxEvents;
    /** Looks a broadcast transaction up by hash (resolves a timed-out creation). */
    getTxLanding: (txHash: string) => Promise<TxLanding>;
}

export const defaultCreateDaoServices: CreateDaoServices = {
    getParams: getDaoParams,
    getSources: getDaoStakeSources,
    getDaoByAddress,
    fetchTxEvents: getTxEvents,
    getTxLanding,
};

/**
 * The flow of a SubDAO: a DAO another DAO creates, by proposal or from its admin console. The parent DAO is the
 * creator and the admin (no Admin step), a Stakers SubDAO may start with no voters, the creation fee comes from the
 * parent's treasury, and nothing is signed here: the last button hands the message to the host.
 */
export interface SubDaoMode {
    /** The parent DAO: creator and admin of the new DAO; its treasury pays the fee. */
    parent: {name: string; address: string};
    /** What the parent's treasury holds, per token; null when it could not be read. */
    treasury: DaoCoin[] | null;
    /** What the rest of the proposal already spends from the treasury, per token (base units). */
    otherSpend?: DaoCoin[];
    /** The actions run at once, in the transaction that is signed (an admin console): a short treasury blocks adding. */
    runsNow?: boolean;
    /** Opens on Review (Edit of a SubDAO already added, with its `draft`). */
    startAt?: 'review';
    /** The last button; default "Add to proposal". */
    addLabel?: string;
    onAdd: (added: SubDaoAdded) => void;
}

/** What a SubDAO flow hands back: the message the parent runs, its fields as plain JSON, and the draft to reopen it with. */
export interface SubDaoAdded {
    msg: EncodeObject;
    args: CreateDaoArgs;
    draft: CreateDaoDraft;
}

interface FlowBaseProps {
    /** Fills the form in beforehand (the Factory's stake DAO of a token). */
    preset?: CreateDaoPreset;
    /** What the host fixes: the type step, the staking token (the token itself, not a flag). */
    locked?: CreateDaoLocked;
    /** An unsent draft the host kept. Every field the `preset` fills in, and a locked type or token, wins over it; the rest of the draft is kept. */
    draft?: CreateDaoDraft;
    /** The draft changed; `undefined` once the DAO was created, so the host can forget it. */
    onDraftChange?: (draft: CreateDaoDraft | undefined) => void;
    services?: Partial<CreateDaoServices>;
    /** Steps the host draws before this flow (the Factory's Voters and Token questions): the numbering continues after them. */
    stepsBefore?: number;
    /** Another name for a step ("Rewards" / "Members" for the Voters step in the Factory). */
    stepNames?: Partial<Record<CreateDaoStep, string>>;
    /** The DAO name search of the Admin step; without it the admin is typed or pasted as an address. */
    daoSearch?: DaoNameSearch;
    /** On a phone, finished steps fold into one "n steps done" row. */
    foldDone?: boolean;
    /** What the "Your DAO" side panel shows, reported after every change (`undefined` when the flow goes away). */
    onPanel?: (panel: CreateDaoPanel | undefined) => void;
}

/** The answers so far and what the wallet pays: the data of a host's "Your DAO" panel. Plain strings only. */
export interface CreateDaoPanel {
    rows: {label: string; value: string}[];
    pay?: {
        fee: string; holds: string; enough: boolean | null;
        /** The creation fee as the chain asks it (native denom, base units); absent when there is none. */
        feeCoin?: {denom: string; amount: string};
    };
}

export type CreateDaoFlowProps = FlowBaseProps & (
    /** Signed by the wallet, which pays the fee. Called once the DAO exists: the host routes to it. */
    | {subDao?: undefined; onCreated: (created: DaoCreated) => void}
    /** A SubDAO: nothing is signed here. */
    | {subDao: SubDaoMode; onCreated?: undefined}
);

const STEP_TITLES: Record<CreateDaoStep, string> = {type: 'Type', name: 'Name', voters: 'Voters', admin: 'Admin', rules: 'Rules', review: 'Review'};

type Loaded<T> = {status: 'idle'} | {status: 'loading'} | {status: 'error'; message: string; unsupported?: boolean} | {status: 'ready'; data: T};

/**
 * The guided Create-DAO flow: type, name, voters, admin, rules, review, then one MsgCreateDao
 * signed in direct mode. It draws steps only (no page title), in the host app's colours, so a
 * host mounts it inside its own page: the Factory, with a stake preset or a member list. With
 * `subDao` it is the flow of a DAO another DAO creates (the DAO app's proposal action): no Admin
 * step, and the message goes back to the host instead of being signed.
 */
export const CreateDaoFlow = (props: CreateDaoFlowProps) => {
    const services = useMemo<CreateDaoServices>(() => ({...defaultCreateDaoServices, ...props.services}), [props.services]);
    const {address} = useChain(getChainName());
    const [attempt, setAttempt] = useState(0);
    const [params, setParams] = useState<Loaded<DaoParams>>({status: 'loading'});

    useEffect(() => {
        let cancelled = false;
        services.getParams().then(
            (data) => { if (!cancelled) setParams({status: 'ready', data}); },
            (e) => {
                if (cancelled) return;
                setParams({status: 'error', message: e instanceof Error ? e.message : String(e), unsupported: e instanceof DaoModuleNotSupportedError});
            },
        );
        return () => { cancelled = true; };
    }, [services, attempt]);

    if (params.status === 'loading' || params.status === 'idle') return <Shimmer h="320px" borderRadius="16px" aria-hidden/>;
    if (params.status === 'error') {
        return params.unsupported
            ? <PageState kind="empty" title="DAOs arrive with the v8.3.0 upgrade" description="This network does not run the DAO module yet."/>
            : <Notice status="danger" title="Could not read the DAO settings">
                {params.message}{' '}
                <Button size="xs" variant="outline" onClick={() => { setParams({status: 'loading'}); setAttempt(a => a + 1); }}>Retry</Button>
            </Notice>;
    }
    if (props.subDao) return <SubDaoWizard {...props} subDao={props.subDao} services={services} params={params.data}/>;
    const onCreated = props.onCreated;
    if (!onCreated) return null;
    if (!address) {
        return <Notice status="info" title="Connect your wallet">You sign the creation with your wallet, and it pays the creation fee. Connect it to start.</Notice>;
    }

    return <WalletWizard {...props} onCreated={onCreated} services={services} params={params.data} creator={address}/>;
};

/** A step's footer: the error text it shows (if any), Back and the primary button. `disabled` alone decides the button. */
const Nav = ({onBack, backLabel = 'Back', onNext, nextLabel = 'Continue', error, disabled}: {
    onBack?: () => void; backLabel?: string; onNext: () => void; nextLabel?: string; error?: string; disabled?: boolean;
}) => (
    <Flex direction="column" gap="10px" pt="8px" borderTopWidth="1px" borderColor="hg.hairline">
        {error && <chakra.span fontSize="13px" color="hg.danger" role="alert" data-testid="step-error">{error}</chakra.span>}
        <Flex justify="space-between" align="center" gap="12px" wrap="wrap">
            {onBack ? <WizardBackButton onClick={onBack}>{backLabel}</WizardBackButton> : <span/>}
            <Button variant={hgVariant('primary')} onClick={onNext} disabled={disabled}>{nextLabel}</Button>
        </Flex>
    </Flex>
);

/** What the Review step ends with: the money box, then the notices and the buttons. Drawn by the mode (wallet or SubDAO). */
interface FinishParts {
    /** What the "Your DAO" panel shows under "You will pay" (wallet mode only). */
    pay?: CreateDaoPanel['pay'];
    fee: ReactNode;
    footer: ReactNode;
}

interface FinishInput {
    draft: CreateDaoDraft;
    ctx: CreateDaoContext;
    reviewError: string | undefined;
    back: () => void;
}

interface WizardProps extends FlowBaseProps {
    services: CreateDaoServices;
    params: DaoParams;
    creator: string;
    subDao?: SubDaoMode;
    /** The DAO exists or may: the steps can no longer be edited. */
    done: boolean;
    finish: (input: FinishInput) => FinishParts;
}

/** The wallet's flow: the wallet signs and pays the fee. */
const WalletWizard = (props: FlowBaseProps & {onCreated: (created: DaoCreated) => void; services: CreateDaoServices; params: DaoParams; creator: string}) => {
    const {onCreated, onDraftChange, services, params} = props;
    const {denomTicker, denomDecimals} = useAssets();
    const {tx} = useBZETx();
    const {submit, check, status, error: submitError, txHash} = useCreateDao({tx, fetchTxEvents: services.fetchTxEvents, getTxLanding: services.getTxLanding});
    const fee = params.dao_creation_fee;
    const hasFee = /[1-9]/.test(fee.amount);
    const gas = useGasFeeEstimate('create-dao');
    const estimate = useFeeEstimate(hasFee ? {denom: fee.denom, amount: fee.amount} : undefined, {gasFee: gas.estimate});
    const {denom: txFeeDenom} = useTxFeeDenom();
    // what the chain will really take (fee token or BZE) and the balance it is taken from
    const payDenom = estimate.resolvedFee?.denom ?? fee.denom;
    const {balance} = useBalance(payDenom);
    const feeText = daoCreationFeeText({fee, destination: params.dao_creation_fee_destination, txFeeDenom, decimalsOf: denomDecimals, tickerOf: denomTicker});
    const cannotPay = hasFee && !estimate.isLoading && estimate.method === 'insufficient';
    const {getBalanceByDenom} = useBalances();
    // how much is missing once the gas and the fee are summed, preferring the denom the fee is taken in
    const shortfalls = cannotPay
        ? canAffordTx({
            gasFee: {denom: gas.denom, amount: gas.amount},
            moduleFee: estimate.resolvedFee ?? {denom: fee.denom, amount: fee.amount},
            balanceOf: denom => getBalanceByDenom(denom).amount,
        }).shortfalls
        : [];
    const shortfall = shortfalls.find(s => s.denom === payDenom) ?? shortfalls[0];
    const heldText = `${prettyAmount(uAmountToBigNumberAmount(balance.amount, denomDecimals(payDenom)))} ${denomTicker(payDenom)}`;
    // short of the fee: the chain falls back to the native fee, so the line shows that balance
    const nativeHeldText = `${prettyAmount(uAmountToBigNumberAmount(getBalanceByDenom(fee.denom).amount, denomDecimals(fee.denom)))} ${denomTicker(fee.denom)}`;
    // no denom named by the summed check: count the native fee (+ gas in that denom) against its balance
    const feeMissing = new BigNumber(fee.amount)
        .plus(gas.denom === fee.denom ? (gas.amount ?? 0) : 0)
        .minus(getBalanceByDenom(fee.denom).amount);
    const shortText = shortfall
        ? `${prettyAmount(uAmountToBigNumberAmount(shortfall.missing, denomDecimals(shortfall.denom)))} ${denomTicker(shortfall.denom)} short.`
        : feeMissing.gt(0)
            ? `${prettyAmount(uAmountToBigNumberAmount(feeMissing, denomDecimals(fee.denom)))} ${denomTicker(fee.denom)} short.`
            : 'not enough.';
    const done = status === 'created' || status === 'unread' || status === 'pending';

    const end = (result: {status: string; created?: DaoCreated}) => {
        // the DAO exists, so the draft is spent, whether or not its id could be read
        if (result.status === 'created' || result.status === 'unread') onDraftChange?.(undefined);
        if (result.status === 'created' && result.created) onCreated(result.created);
    };

    const finish = ({draft, ctx, reviewError, back}: FinishInput): FinishParts => {
        const create = async () => {
            const built = buildCreateDaoFromDraft(draft, ctx);
            if ('error' in built) return;
            end(await submit(built.msg));
        };
        return {
            pay: {
                fee: hasFee ? feeText.amount : 'No creation fee',
                holds: `${prettyAmount(uAmountToBigNumberAmount(balance.amount, denomDecimals(payDenom)))} ${denomTicker(payDenom)}`,
                enough: hasFee ? !cannotPay : null,
                ...(hasFee ? {feeCoin: {denom: fee.denom, amount: fee.amount}} : {}),
            },
            fee: (
                <Flex direction="column" gap="8px" p="16px" borderRadius="hg.md" bg="hg.inset" data-testid="review-fee">
                    <chakra.span fontSize="12px" fontWeight="700" letterSpacing="0.12em" textTransform="uppercase" color="fg.muted">What leaves your wallet</chakra.span>
                    {hasFee && <FeeEstimateRow txKind="create-dao" fee={{denom: fee.denom, amount: fee.amount}} label="Creation fee" description={`A one-time payment to create the DAO. It ${feeText.destination}.`}/>}
                    {/* the Creation fee row already says the amount and where it goes */}
                    {!hasFee && <chakra.span fontSize="14px" data-testid="fee-amount">No creation fee</chakra.span>}
                    {hasFee && <chakra.span fontSize="13px" color="fg.muted">Paid in: {feeText.paidIn} {feeText.transferFeeNote}</chakra.span>}
                    <chakra.span fontSize="14px" data-testid="fee-balance" color={!hasFee ? undefined : cannotPay ? 'hg.danger' : 'hg.success'}>
                        {!hasFee ? `You hold ${heldText}` : cannotPay ? `You hold ${nativeHeldText}: ${shortText}` : `You hold enough ${denomTicker(payDenom)}`}
                    </chakra.span>
                </Flex>
            ),
            footer: (
                <>
                    {status === 'unread' && (
                        <Notice status="success" title="The DAO was created">
                            The transaction went through, but its number could not be read.{' '}
                            {txHash && <a href={getExplorerTxURL(txHash)} target="_blank" rel="noreferrer">View the transaction</a>} Find the DAO in the list of all DAOs.
                        </Notice>
                    )}
                    {status === 'pending' && (
                        <Notice status="warning" title="Waiting for the chain">
                            The transaction was sent but is not confirmed yet. It may still land, so it cannot be sent again.{' '}
                            {txHash && <><a href={getExplorerTxURL(txHash)} target="_blank" rel="noreferrer">View the transaction</a>{' '}</>}
                            <Button size="xs" variant="outline" onClick={async () => end(await check())} data-testid="check-tx">Check again</Button>
                            {submitError && <><br/>{submitError}</>}
                        </Notice>
                    )}
                    {status === 'failed' && submitError && <Notice status="danger" title="The DAO was not created" >{submitError}</Notice>}
                    <Nav
                        onBack={done ? undefined : back}
                        onNext={create}
                        nextLabel={status === 'signing' ? 'Waiting for your wallet…' : `Create DAO${hasFee ? ` · pay ${feeText.amount}` : ''}`}
                        error={reviewError}
                        disabled={status === 'signing' || done || cannotPay || !!reviewError}
                    />
                </>
            ),
        };
    };

    return <Wizard {...props} done={done} finish={finish}/>;
};

const sumOf = (coins: readonly DaoCoin[] | null | undefined, denom: string): BigNumber =>
    (coins ?? []).filter(c => c.denom === denom).reduce((total, c) => total.plus(c.amount), new BigNumber(0));

/** A SubDAO's flow: nothing is signed, the fee comes from the parent's treasury, the last button hands the message back. */
const SubDaoWizard = (props: FlowBaseProps & {subDao: SubDaoMode; services: CreateDaoServices; params: DaoParams}) => {
    const {subDao, params} = props;
    const {denomTicker, denomDecimals} = useAssets();
    const {parent} = subDao;
    const fee = params.dao_creation_fee;
    const hasFee = /[1-9]/.test(fee.amount);
    const coin = (denom: string, amount: BigNumber.Value) => `${prettyAmount(uAmountToBigNumberAmount(new BigNumber(amount).toFixed(0), denomDecimals(denom)))} ${denomTicker(denom)}`;
    const feeAmount = coin(fee.denom, fee.amount);
    const destination = daoFeeDestinationTail(params.dao_creation_fee_destination);
    const held = subDao.treasury === null ? null : sumOf(subDao.treasury, fee.denom);
    const others = sumOf(subDao.otherSpend, fee.denom);
    const spends = others.plus(hasFee ? fee.amount : 0);
    const short = hasFee && held !== null && spends.gt(held);
    const blocked = short && !!subDao.runsNow;

    const finish = ({draft, ctx, reviewError, back}: FinishInput): FinishParts => {
        const add = () => {
            const built = subDaoArgsFromDraft(draft, ctx);
            if ('error' in built) return;
            subDao.onAdd({msg: buildCreateDaoMsg(built.args), args: built.args, draft});
        };
        const shortText = others.gt(0)
            ? `with the fee this proposal spends ${coin(fee.denom, spends)}, the treasury holds ${coin(fee.denom, held ?? 0)}`
            : `the treasury holds ${coin(fee.denom, held ?? 0)} and the fee is ${feeAmount}`;
        return {
            fee: (
                <Flex direction="column" gap="6px" p="16px" borderRadius="hg.md" bg="hg.inset" data-testid="review-fee">
                    <chakra.span fontSize="14px" data-testid="fee-amount">
                        {hasFee
                            ? <>{`Paid from ${parent.name}'s treasury${subDao.runsNow ? ' now' : ''}: `}<strong>{feeAmount}</strong>{`, ${destination}`}</>
                            : 'No creation fee'}
                    </chakra.span>
                    {hasFee && (
                        <chakra.span fontSize="13px" color={held === null ? 'fg.muted' : short ? 'hg.warning' : 'hg.success'} data-testid="fee-balance">
                            {held === null
                                ? 'The treasury could not be read right now.'
                                : short
                                    ? `Treasury holds ${coin(fee.denom, held)}: ${coin(fee.denom, spends.minus(held))} short.`
                                    : `Treasury holds enough ${denomTicker(fee.denom)}`}
                        </chakra.span>
                    )}
                </Flex>
            ),
            footer: (
                <>
                    {short && !subDao.runsNow && (
                        <Notice status="warning">
                            <span data-testid="treasury-short">{`Not enough today: ${shortText}. If it is still short when it passes, the actions fail and anyone can retry until the deadline.`}</span>
                        </Notice>
                    )}
                    {blocked && (
                        <Notice status="danger">
                            <span data-testid="treasury-short">{`The treasury holds ${coin(fee.denom, held ?? 0)}; ${others.gt(0) ? `with the fee these actions spend ${coin(fee.denom, spends)}` : `the fee is ${feeAmount}`}. Add funds first: this runs now, all or nothing.`}</span>
                        </Notice>
                    )}
                    <Nav onBack={back} onNext={add} nextLabel={subDao.addLabel ?? 'Add to proposal'} error={reviewError} disabled={blocked || !!reviewError}/>
                </>
            ),
        };
    };

    return <Wizard {...props} creator={parent.address} done={false} finish={finish}/>;
};

const Wizard = ({preset, locked, draft: savedDraft, onDraftChange, services, params, creator, subDao, done, finish, stepsBefore = 0, stepNames, daoSearch, foldDone, onPanel}: WizardProps) => {
    const {denomTicker, denomDecimals, getAsset} = useAssets();
    // a token's supply: the Token community preset's deposit follows it
    const supplyOf = daoSupplyOf(getAsset);
    // every coin except LP shares: a proposal cost or deposit can be paid in any of them
    const rulesCoins = useCoinOptions();
    const nativeDenom = getChainNativeAssetDenom();
    const lockedStakingDenom = locked?.stakingDenom;
    const steps = subDao ? CREATE_SUBDAO_STEPS : CREATE_DAO_STEPS;
    // a step the host fixed is not drawn, nor counted: one numbered list, the host's steps first
    const shownSteps = steps.filter(s => !(s === 'type' && locked?.type));
    // the people step is "Voters" for stakers and "Members" for a member list, wherever the flow runs
    const titleOf = (s: CreateDaoStep) => stepNames?.[s] ?? (s === 'voters' && draft.type !== 'DAO_TYPE_STAKE' ? 'Members' : STEP_TITLES[s]);
    const [expanded, setExpanded] = useState(false);
    const csvInput = useRef<HTMLInputElement>(null);
    const validate = subDao ? validateSubDaoStep : validateCreateDaoStep;
    const [draft, setDraft] = useState<CreateDaoDraft>(() => {
        const ctx = {decimalsOf: denomDecimals, nativeDenom, supplyOf};
        const base = subDao ? initialSubDaoDraft({parent: creator, ctx}) : initialDraft({creator, preset, locked, ctx});
        const restored = restoreDraft(savedDraft, base, locked, preset);
        // nothing is preselected: the type counts as chosen once the host fixed it, or the saved draft had it chosen
        const typeChosen = !!locked?.type || preset?.type !== undefined || (savedDraft ? savedDraft.typeChosen !== false : false);
        return {...restored, typeChosen};
    });
    const [step, setStep] = useState<CreateDaoStep>(subDao?.startAt === 'review' && savedDraft ? 'review' : locked?.type ? 'name' : 'type');
    // what the DAO name field holds: a name waiting for a pick leaves the address empty
    const [adminText, setAdminText] = useState('');
    // a SubDAO that starts with no voters reads no rewards until they are wanted
    const wantsSources = draft.type === 'DAO_TYPE_STAKE' && !(subDao && subDaoHasNoVoters(draft));
    const [attempt, setAttempt] = useState(wantsSources ? 1 : 0);
    const [sources, setSources] = useState<Loaded<DaoStakeSource[]>>({status: wantsSources ? 'loading' : 'idle'});

    useEffect(() => {
        if (attempt === 0) return;
        let cancelled = false;
        services.getSources().then(
            (data) => { if (!cancelled) setSources({status: 'ready', data}); },
            (e) => { if (!cancelled) setSources({status: 'error', message: e instanceof Error ? e.message : String(e)}); },
        );
        return () => { cancelled = true; };
    }, [services, attempt]);

    useEffect(() => { onDraftChange?.(draft); }, [draft, onDraftChange]);

    const ctx: CreateDaoContext = {
        creator,
        params,
        sources: sources.status === 'ready' ? sources.data : [],
        lockedStakingDenom,
        nativeDenom,
        decimalsOf: denomDecimals,
        tickerOf: denomTicker,
        supplyOf,
    };
    const stake = draft.type === 'DAO_TYPE_STAKE';
    // a SubDAO that starts with no voters needs no rewards read
    const noVoters = !!subDao && subDaoHasNoVoters(draft);
    const sourcesPending = stake && !noVoters && sources.status !== 'ready';
    const sourcesNote = sources.status === 'error' ? 'The rewards could not be read.' : 'Loading the rewards…';
    const errorOf = (s: CreateDaoStep): string | undefined => {
        if (sourcesPending && (s === 'voters' || s === 'admin' || s === 'review')) return sourcesNote;
        return validate(s, draft, ctx);
    };
    // a step's error text waits until one of its fields was edited or left (Continue stays off meanwhile)
    const [touched, setTouched] = useState<Partial<Record<CreateDaoStep, boolean>>>({});
    const touch = (s: CreateDaoStep) => setTouched(t => (t[s] ? t : {...t, [s]: true}));
    const shownErrorOf = (s: CreateDaoStep): string | undefined => {
        if (sourcesPending && (s === 'voters' || s === 'admin')) return sourcesNote;
        return touched[s] ? errorOf(s) : undefined;
    };

    const patch = (p: Partial<CreateDaoDraft>) => {
        setDraft(d => ({...d, ...p}));
        if ('name' in p || 'description' in p) touch('name');
        if ('membersText' in p || 'electorate' in p || 'votersLater' in p) touch('voters');
        if ('adminAddress' in p) touch('admin');
    };
    const idx = steps.indexOf(step);
    // the Token community deposit is paid in the staking token, known once the voters are picked
    // (a SubDAO with no voters yet has none: its preset asks no deposit)
    const goTo = (s: CreateDaoStep) => {
        // the admin field starts again from the draft's address when it opens
        setAdminText('');
        if (s === 'rules' || s === 'review') setDraft(d => (subDao ? withoutVotersDeposit(withPresetDeposit(d, stakingDenomOf(d, ctx), supplyOf), supplyOf) : withPresetDeposit(d, stakingDenomOf(d, ctx), supplyOf)));
        setStep(s);
    };
    const next = () => goTo(steps[idx + 1]);
    const back = () => goTo(steps[Math.max(idx - 1, locked?.type ? 1 : 0)]);
    const stateOf = (s: CreateDaoStep) => (s === step ? 'active' : steps.indexOf(s) < idx ? 'done' : 'todo') as 'done' | 'active' | 'todo';

    const chooseType = (type: CreateDaoDraft['type']) => {
        if (type === draft.type) {
            // the type the draft starts with is no answer until it is picked
            // (a Stakers draft already reads its rewards from the start, so there is nothing more to load)
            if (!draft.typeChosen) patch({typeChosen: true});
            return;
        }
        const keepPreset = isRulesEdited(draft.presetId, draft.rules, {depositDenom: stakingDenomOf(draft, ctx), nativeDenom, supplyOf});
        const presetId = type === 'DAO_TYPE_STAKE' ? 'token-community' : 'simple-majority';
        const rules = presetRules(presetId, type === 'DAO_TYPE_STAKE' ? lockedStakingDenom : undefined, supplyOf);
        // a member list has no Token community preset: edited rules stay, as the user's own
        const dropPreset = keepPreset && type !== 'DAO_TYPE_STAKE' && draft.presetId === 'token-community';
        patch({
            type,
            typeChosen: true,
            ...(dropPreset ? {presetId: 'custom' as const, presetDepositDenom: null} : keepPreset ? {} : {
                presetId,
                rules,
                presetDepositDenom: type === 'DAO_TYPE_STAKE' ? rules.depositDenom || null : null,
            }),
        });
        if (type === 'DAO_TYPE_STAKE' && sources.status === 'idle' && !(subDao && draft.votersLater)) {
            setSources({status: 'loading'});
            setAttempt(a => a + 1);
        }
    };

    const stakingDenom = stakingDenomOf(draft, ctx);
    const rows = daoSourceRows({sources: ctx.sources, electorate: draft.electorate, params, lockedDenom: lockedStakingDenom, tickerOf: denomTicker});
    const summary = summarizeDaoElectorate(draft.electorate, ctx.sources, lockedStakingDenom);
    const members = memberRows(draft.membersText);
    const parsed = rulesToConfig(draft.rules, {...ctx, stake});
    const voters = stake ? 'voting power' : 'members';
    // a SubDAO with no voters yet has no staking token, so its Token community preset asks no deposit
    const rulesDepositDenom = noVoters ? undefined : stakingDenom;
    // the Token community deposit was filled while the token's supply was unknown (none asked): once the supply is
    // known, an untouched preset gets its deposit (an edited one, or one already filled, is left alone)
    const rulesSupply = rulesDepositDenom ? supplyOf(rulesDepositDenom) : undefined;
    const [seenSupply, setSeenSupply] = useState(rulesSupply);
    if (rulesSupply !== seenSupply) {
        setSeenSupply(rulesSupply);
        if (seenSupply === undefined && rulesSupply !== undefined) {
            setDraft(d => (d.rules.depositAmount === '' ? withPresetDeposit(d, rulesDepositDenom, supplyOf) : d));
        }
    }
    const presetName = rulesPresetLabel(draft.presetId, draft.rules, {depositDenom: rulesDepositDenom, nativeDenom, supplyOf, stake});
    // the rewards are read only when they are wanted (a SubDAO that starts with no voters never reads them)
    const loadSources = () => {
        if (sources.status !== 'idle') return;
        setSources({status: 'loading'});
        setAttempt(a => a + 1);
    };

    const [adminDao, setAdminDao] = useState<{address: string; dao: Dao | null} | undefined>();
    const adminTyped = draft.adminAddress.trim().toLowerCase();
    const adminValid = draft.adminChoice === 'other' && !validateCreateDaoStep('admin', {...draft, adminChoice: 'other'}, ctx);
    useEffect(() => {
        if (!adminValid) return;
        let cancelled = false;
        services.getDaoByAddress(adminTyped).then(
            (dao) => { if (!cancelled) setAdminDao({address: adminTyped, dao}); },
            () => { if (!cancelled) setAdminDao({address: adminTyped, dao: null}); },
        );
        return () => { cancelled = true; };
    }, [services, adminTyped, adminValid]);
    const adminIsDao = adminValid && adminDao?.address === adminTyped ? adminDao.dao : null;

    // "Compounded reward + 2 simple rewards": what counts as voting power, in the words of the rewards
    const simpleCount = draft.electorate.sr_ids.length;
    const rewardsText = [
        draft.electorate.dr_denom ? 'Compounded reward' : '',
        simpleCount > 0 ? `${simpleCount} simple reward${simpleCount === 1 ? '' : 's'}` : '',
    ].filter(Boolean).join(' + ') || 'None picked';
    const summaries: Record<CreateDaoStep, string> = {
        type: stake ? 'Stakers' : 'A member list',
        name: draft.name,
        voters: noVoters
            ? 'None yet'
            : stake
                ? (subDao
                    ? `${summary.count} reward${summary.count === 1 ? '' : 's'}${summary.stakingDenom ? ` staking ${denomTicker(summary.stakingDenom)}` : ''}`
                    : rewardsText)
                : `${validMembers(draft.membersText).length} ${plural(validMembers(draft.membersText).length, 'member', 'members')}`,
        admin: draft.adminChoice === 'voters' ? 'Nobody: its voters decide' : draft.adminChoice === 'me' ? 'You, for now' : adminIsDao ? adminIsDao.name : draft.adminAddress,
        rules: presetName,
        review: '',
    };

    const reviewError = errorOf('review');
    // the flow's own finished steps; on a phone they fold into one row (Factory), unless the user opened them
    const doneSteps = shownSteps.filter(s => foldDone && !done && stateOf(s) === 'done');
    const foldedCount = doneSteps.length;
    const foldedLast = doneSteps.length ? summaries[doneSteps[doneSteps.length - 1]] : '';
    const end = finish({draft, ctx, reviewError, back});
    const panelRows = shownSteps.filter(s => s !== 'review' && stateOf(s) === 'done').map(s => ({label: titleOf(s), value: summaries[s]}));
    const panel: CreateDaoPanel = {rows: panelRows, ...(end.pay ? {pay: end.pay} : {})};
    const panelKey = JSON.stringify(panel);
    useEffect(() => { onPanel?.(JSON.parse(panelKey) as CreateDaoPanel); }, [panelKey, onPanel]);
    useEffect(() => () => onPanel?.(undefined), [onPanel]);
    // the rules' coin lists: BZE, then the staked token(s) of the voters, then (the form adds it) the coin set now
    const rulesCoinPins = [...new Set([nativeDenom, ...(rulesDepositDenom ? [rulesDepositDenom] : []), ...(stake && lockedStakingDenom ? [lockedStakingDenom] : [])])]
        .map((denom) => ({denom, note: denom === nativeDenom ? 'The chain coin' : 'Your voters stake it'}));
    const rulesFixCount = rulesFieldErrorCount(draft.rules, {...ctx, stake});
    const parentName = subDao?.parent.name ?? '';

    return (
        <Flex direction="column" gap="12px" data-testid="create-dao-flow" data-mode={subDao ? 'subdao' : 'wallet'}>
            {subDao && (
                <Flex align="center" gap="10px" p="10px 14px" borderRadius="hg.md" bg="hg.inset" borderWidth="1px" borderColor="hg.hairline" fontSize="14px" data-testid="subdao-run-by">
                    <chakra.span>Run by <strong>{parentName}</strong></chakra.span>
                    <InfoTip label="About Run by" align="start" testId="subdao-run-by-tip">{`${parentName}'s proposals act for it, without its own vote. Hand it to its voters later from Manage.`}</InfoTip>
                </Flex>
            )}
            {foldedCount >= 2 && !expanded && (
                <Flex display={{base: 'flex', md: 'none'}} align="center" gap="12px" p="12px 16px" minH="52px" borderRadius="hg.md" borderWidth="1px" borderColor="hg.hairline" bg="hg.card" data-testid="steps-folded">
                    <chakra.span flex="none" color="hg.success" aria-hidden>✓</chakra.span>
                    <chakra.span flex="1" minW="0" fontSize="14px" fontWeight="600" overflow="hidden" textOverflow="ellipsis" whiteSpace="nowrap">{foldedCount} steps done{foldedLast ? ` · ${foldedLast}` : ''}</chakra.span>
                    <Button size="sm" variant="ghost" minH="44px" onClick={() => setExpanded(true)}>Show</Button>
                </Flex>
            )}
            {shownSteps.map((s, i) => {
                const state = stateOf(s);
                const folding = foldedCount >= 2 && !expanded && state === 'done';
                const common = {testId: `step-${s}`, number: i + 1 + stepsBefore, total: shownSteps.length + stepsBefore, title: titleOf(s), state, summary: summaries[s], onEdit: done ? undefined : () => goTo(s), folded: folding};
                if (s === 'type') {
                    return (
                        <WizardStep key={s} {...common} question="Who votes in your DAO?">
                            <DaoVotersChoice
                                value={!draft.typeChosen ? undefined : stake ? 'stakers' : 'members'}
                                onChange={(v) => chooseType(v === 'stakers' ? 'DAO_TYPE_STAKE' : 'DAO_TYPE_STATIC_LIST')}
                            />
                            <Nav onNext={next} disabled={!draft.typeChosen}/>
                        </WizardStep>
                    );
                }
                if (s === 'name') {
                    const nameCount = textCount(draft.name, DAO_MAX_NAME_BYTES);
                    const descriptionCount = textCount(draft.description, DAO_MAX_DESCRIPTION_BYTES);
                    return (
                        <WizardStep key={s} {...common} question="What is it called?">
                            <Field label="Name" hint={<chakra.span color={nameCount.over ? 'hg.danger' : undefined} data-testid="name-count">{nameCount.text}</chakra.span>}>
                                <TextInput value={draft.name} onChange={(e) => patch({name: e.target.value})} onBlur={() => touch('name')} placeholder="Hive Council"/>
                            </Field>
                            <Field label="Description (optional)" hint={<chakra.span color={descriptionCount.over ? 'hg.danger' : undefined} data-testid="description-count">{descriptionCount.text}</chakra.span>}>
                                <TextArea rows={4} value={draft.description} onChange={(e) => patch({description: e.target.value})} onBlur={() => touch('name')}/>
                            </Field>
                            <chakra.span fontSize="12px" color="hg.text.faint">Both can change later by proposal.</chakra.span>
                            <Nav onBack={locked?.type ? undefined : back} onNext={next} error={shownErrorOf('name')} disabled={!!errorOf('name')}/>
                        </WizardStep>
                    );
                }
                if (s === 'voters') {
                    return (
                        <WizardStep key={s} {...common} question={stake ? 'Whose stake votes?' : 'Who are the members?'}>
                            {stake && subDao && (
                                <Flex direction="column" gap="10px" role="radiogroup" aria-label="Voters">
                                    <WizardChoiceCard testId="voters-later" selected={noVoters} onSelect={() => patch({votersLater: true})} title={`None yet, ${parentName} runs it`} badge="Default" text="Add voters later by proposal."/>
                                    <WizardChoiceCard testId="voters-now" selected={!noVoters} onSelect={() => { patch({votersLater: false}); loadSources(); }} title="Pick staking rewards now" text="Same picker as in the Factory."/>
                                </Flex>
                            )}
                            {stake ? (
                                noVoters ? null
                                : sources.status === 'loading' || sources.status === 'idle' ? <Shimmer h="160px" borderRadius="16px" aria-hidden/>
                                : sources.status === 'error'
                                    ? <Notice status="danger" title="Could not read the rewards">{sources.message}{' '}
                                        <Button size="xs" variant="outline" onClick={() => { setSources({status: 'loading'}); setAttempt(a => a + 1); }}>Retry</Button></Notice>
                                    : <DaoSourcePicker
                                        rows={rows}
                                        summary={summary}
                                        params={params}
                                        locked={!!lockedStakingDenom}
                                        tickerOf={denomTicker}
                                        decimalsOf={denomDecimals}
                                        onToggle={(source, on) => patch({electorate: toggleDaoSource(draft.electorate, source, on)})}
                                    />
                            ) : (
                                <>
                                    <Field
                                        label="Members"
                                        hint={subDao
                                            ? `One address per line, or paste a list. At least one member, up to ${params.max_static_members}.`
                                            : `One address per line, or paste a list. Up to ${params.max_static_members} members. You are added first; remove yourself if you only set it up.`}
                                        tip={subDao
                                            ? 'The chain needs at least one member for a member list, even when another DAO runs it. A Stakers SubDAO can start with none.'
                                            : 'Every member gets one vote. A member added later votes only on proposals submitted after they joined.'}
                                    >
                                        <TextArea rows={6} value={draft.membersText} onChange={(e) => patch({membersText: e.target.value})} onBlur={() => touch('voters')} placeholder="bze1…" style={{fontFamily: 'monospace'}} aria-label="Members"/>
                                    </Field>
                                    <Flex align="center" gap="10px">
                                        <Button variant="outline" size="sm" minH="44px" onClick={() => csvInput.current?.click()} data-testid="import-csv">Import CSV</Button>
                                        <chakra.input ref={csvInput} type="file" display="none" accept=".csv,.txt,text/csv,text/plain" aria-label="CSV file" data-testid="import-csv-file" onChange={async (e) => {
                                            const file = e.target.files?.[0];
                                            if (file) patch({membersText: `${draft.membersText.trim()}\n${await file.text()}`.trim()});
                                            e.target.value = '';
                                        }}/>
                                    </Flex>
                                    <chakra.span fontSize="13px" color="fg.muted" data-testid="member-count">
                                        {members.filter(r => !r.error).length} valid · {members.filter(r => r.error).length} to fix · up to {params.max_static_members} members
                                    </chakra.span>
                                    {members.filter(r => r.error).map(r => (
                                        <chakra.span key={r.line} fontSize="12px" color="hg.danger" data-testid="member-error">Line {r.line}: {r.address.length > 18 ? `${r.address.slice(0, 10)}…${r.address.slice(-4)}` : r.address}: {r.error}</chakra.span>
                                    ))}
                                </>
                            )}
                            <Nav onBack={back} onNext={next} error={shownErrorOf('voters')} disabled={!!errorOf('voters')}/>
                        </WizardStep>
                    );
                }
                if (s === 'admin') {
                    // "Nobody" needs voters who can vote today: it is then disabled, says why, and is not picked
                    const live = sourcesPending ? undefined : validateCreateDaoStep('admin', {...draft, adminChoice: 'voters'}, ctx);
                    const picked = draft.adminChoice === 'voters' && live ? undefined : draft.adminChoice;
                    const choose = (adminChoice: CreateDaoDraft['adminChoice']) => {
                        if (adminChoice !== draft.adminChoice) setAdminText('');
                        patch({adminChoice});
                    };
                    // a DAO name typed but no DAO picked yet: the field has no address, and says what to do
                    const namePending = !!daoSearch && picked === 'other' && adminText.trim() !== '' && draft.adminAddress.trim() === '';
                    return (
                        <WizardStep key={s} {...common} question="Who can change the DAO without a vote?">
                            <Flex direction="column" gap="10px" role="radiogroup" aria-label="Admin">
                                <WizardChoiceCard
                                    testId="admin-voters" selected={picked === 'voters'} disabled={!!live} onSelect={() => choose('voters')}
                                    title="Nobody: its voters decide" badge="Most DAOs" text="Every change goes through a proposal and a vote." note={live}
                                />
                                <WizardChoiceCard testId="admin-me" selected={picked === 'me'} onSelect={() => choose('me')} title="Me, for now" text="You can run anything as the DAO while you set it up."/>
                                <WizardChoiceCard testId="admin-other" selected={picked === 'other'} onSelect={() => choose('other')} title="Another address or DAO" text="A person, or a DAO that oversees this one."/>
                            </Flex>
                            {picked === 'other' && (
                                <chakra.div display="flex" flexDirection="column" gap="6px" onBlur={() => touch('admin')}>
                                    <chakra.span fontSize="14px" fontWeight="600">Admin</chakra.span>
                                    {daoSearch
                                        ? <DaoNameField value={draft.adminAddress} onChange={(address) => patch({adminAddress: address})} onTyped={setAdminText} search={daoSearch}/>
                                        : <>
                                            <TextInput value={draft.adminAddress} onChange={(e) => patch({adminAddress: e.target.value})} placeholder="bze1…" aria-label="Admin address" style={{fontFamily: 'monospace'}}/>
                                            {adminIsDao && <chakra.span fontSize="12px" color="hg.text.faint">{`${adminIsDao.name} is a DAO: its voters would run this one.`}</chakra.span>}
                                        </>}
                                    {namePending && <chakra.span fontSize="12px" color="hg.text.faint" data-testid="admin-pick-hint">Pick a DAO from the list, or paste an address.</chakra.span>}
                                </chakra.div>
                            )}
                            {picked !== undefined && picked !== 'voters' && (
                                <Flex align="center" gap="8px" data-testid="admin-warning">
                                    <chakra.span fontSize="13px" color="hg.warning">An admin can run anything as the DAO, including spending the treasury.</chakra.span>
                                    <InfoTip label="About admins" align="start">An admin can run any message as the DAO and change its members and rules. Voters can't remove it; only the admin can hand over, and it can later hand the DAO to its voters.</InfoTip>
                                </Flex>
                            )}
                            {/* the "Nobody" warning stays inside its card; only the address's own error shows here */}
                            <Nav
                                onBack={back}
                                onNext={next}
                                error={sourcesPending ? sourcesNote : picked === 'other' && !namePending ? shownErrorOf('admin') : undefined}
                                disabled={picked === undefined || !!errorOf('admin')}
                            />
                        </WizardStep>
                    );
                }
                if (s === 'rules') {
                    return (
                        <WizardStep key={s} {...common} question="How are decisions made?">
                            <DaoRulesForm
                                presetId={draft.presetId}
                                rules={draft.rules}
                                onChange={(presetId, rules) => setDraft(d => withFilledRules(d, presetId as CreateDaoDraft['presetId'], rules, rulesDepositDenom, supplyOf))}
                                params={params}
                                voters={voters}
                                stake={stake}
                                coins={rulesCoins}
                                suggestedCoins={rulesCoinPins}
                                depositDenom={rulesDepositDenom}
                                supplyOf={supplyOf}
                                tickerOf={denomTicker}
                                decimalsOf={denomDecimals}
                                nativeDenom={nativeDenom}
                                error={errorOf('rules')}
                            />
                            <Nav
                                onBack={back}
                                onNext={next}
                                nextLabel="Continue to review →"
                                error={errorOf('rules') && rulesFixCount > 0 ? `Fix ${rulesFixCount} field${rulesFixCount === 1 ? '' : 's'} to continue.` : errorOf('rules')}
                                disabled={!!errorOf('rules')}
                            />
                        </WizardStep>
                    );
                }
                // review
                const config = 'config' in parsed ? parsed.config : undefined;
                const money = config ? describeProposalMoney(config, {decimalsOf: denomDecimals, tickerOf: denomTicker}) : {cost: '', deposit: ''};
                const freeWarning = config ? freeProposalsWarning(config, params.max_open_proposals) : null;
                const shortMember = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
                const rowsText: [string, ReactNode][] = [
                    ['Type', stake ? 'Stakers: voting power = stake' : 'Member list: one vote per member'],
                    ['Name', draft.name],
                    ...(draft.description ? [['Description', <chakra.span key="d" whiteSpace="pre-wrap">{draft.description}</chakra.span>] as [string, ReactNode]] : []),
                    ['Voters', noVoters
                        ? `None yet, ${parentName} runs it`
                        : stake
                            ? `${summary.count} reward${summary.count === 1 ? '' : 's'}${summary.stakingDenom ? ` staking ${denomTicker(summary.stakingDenom)}` : ''}${summary.count === 0 ? ': to be set up later' : ''}`
                            : `${validMembers(draft.membersText).length}: ${validMembers(draft.membersText).map(a => !subDao && a.toLowerCase() === creator.toLowerCase() ? 'you' : shortMember(a)).join(', ')}`],
                    subDao
                        ? ['Run by', parentName]
                        : ['Admin', draft.adminChoice === 'voters' ? 'None: the DAO governs itself' : adminIsDao ? adminIsDao.name : adminOf(draft, creator) === creator ? 'You' : adminOf(draft, creator)],
                    ['Rules', !config ? '' : subDao
                        ? <chakra.span key="r" display="inline-flex" alignItems="center" gap="6px">{presetName}<InfoTip label="About the rules" align="start">{rulesSentence(config, voters, stake ? {minExpediteDelay: params.min_expedite_delay} : undefined)}</InfoTip></chakra.span>
                        : rulesSentence(config, voters, stake ? {minExpediteDelay: params.min_expedite_delay} : undefined)],
                    ['Proposals', draft.rules.openSubmission ? 'Anyone can submit' : stake ? 'Stakers only' : 'Members only'],
                    ...(config ? ([['Proposal cost', money.cost], ['Proposal deposit', money.deposit]] as [string, ReactNode][]) : []),
                ];
                return (
                    <WizardStep key={s} {...common} question="Review">
                        <chakra.dl m="0" display="flex" flexDirection="column" data-testid="review">
                            {rowsText.map(([k, v]) => (
                                <Flex key={k} gap="16px" py="10px" borderTopWidth="1px" borderColor="hg.hairline" fontSize="14px">
                                    <chakra.dt w="120px" flex="none" color="fg.muted">{k}</chakra.dt>
                                    <chakra.dd m="0" minW="0" wordBreak="break-word" data-testid={`review-${k.toLowerCase()}`}>{v}</chakra.dd>
                                </Flex>
                            ))}
                        </chakra.dl>
                        {end.fee}
                        {freeWarning && !subDao && <Notice status="warning" title="Free proposals">{freeWarning}</Notice>}
                        <chakra.span fontSize="12px" color="hg.text.faint">Permanent: the DAO, its address and its type can't be deleted. The rest can change by proposal.</chakra.span>
                        {end.footer}
                    </WizardStep>
                );
            })}
        </Flex>
    );
};
