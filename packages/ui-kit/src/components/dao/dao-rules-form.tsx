'use client';

import {useId, type ReactNode} from 'react';
import BigNumber from 'bignumber.js';
import {chakra, Flex, SimpleGrid} from '@chakra-ui/react';
import {Notice} from '../hive-glow/status';
import {InfoTip} from '../info-tip';
import {CoinPicker} from '../coin-picker';
import {prettyAmount} from '../../utils/amount';
import {unknownCoinOption, type CoinOption, type CoinPin} from '../../utils/coin-options';
import {
    DAO_RULE_NAMES,
    daoRulesPresets,
    DaoDurationUnit,
    DaoRulesDraft,
    DaoRulesField,
    durationFieldSeconds,
    DaoRulesPreset,
    DaoSupplyOf,
    freeProposalsWarning,
    rulesAmountSet,
    rulesEdits,
    rulesFieldErrors,
    rulesToConfig,
    visibleRulesFields,
} from '../../utils/dao/create';
import {durationSeconds} from '../../utils/dao/msgs';
import {durationText} from '../../utils/duration';
import type {DaoConfig, DaoParams} from '../../types/dao';
import {Select, type SelectChoice} from './dao-form-parts';

export interface DaoRulesFormProps {
    /** The preset picked ('custom' or any id not in `presets`: none). */
    presetId: string;
    rules: DaoRulesDraft;
    /** Every change: the preset stays picked while its fields are edited. */
    onChange: (presetId: string, rules: DaoRulesDraft) => void;
    params: DaoParams;
    /** "members" for a member list, "voting power" for stakers. */
    voters: string;
    /** A stakers DAO: with expedite on, the expedited duration must be at least the params' `min_expedite_delay`. */
    stake: boolean;
    /** The rules the DAO has today, when changing them: an unchanged expedite setting is not checked against the delay. */
    currentRules?: DaoRulesDraft;
    /** The preset cards, in order. Default: Small council, Simple majority, and Token community for stakers (`daoRulesPresets`). */
    presets?: DaoRulesPreset[];
    /** The preset the edited marks and the "was …" notes compare with. Default: the picked one. */
    baselineId?: string;
    /** Every coin a cost or deposit can be paid in (LP shares left out by the host). Without it: `denoms` only. */
    coins?: CoinOption[];
    /** The coins pinned on top of both coin lists, in order (BZE, then the staked tokens); the coin set now follows. */
    suggestedCoins?: CoinPin[];
    /** A plain list of the coins offered when no `coins` are given (the first is the default). */
    denoms?: string[];
    /** The token a Token community deposit is paid in (the staking token), and the deposit's default coin. */
    depositDenom?: string;
    /** A token's total supply: the default Token community preset's deposit follows the `depositDenom` supply. */
    supplyOf?: DaoSupplyOf;
    tickerOf: (denom: string) => string;
    /** A coin's exponent; null while its details are unknown (an amount in it is then refused). */
    decimalsOf: (denom: string) => number | null;
    nativeDenom: string;
    /** The first problem of the rules, shown when no field explains it. */
    error?: string;
    /** How the coin lists open (default `auto`: a sheet on a phone). */
    coinPresentation?: 'auto' | 'popover' | 'sheet';
}

/** The short Free proposals warning: one sentence with the real number of slots, and why a deposit does not stop it. */
const freeProposalsLine = (config: DaoConfig, maxOpen?: string): string => {
    const slots = maxOpen ? `all ${maxOpen} proposal slots` : 'every proposal slot';
    // free only with no cost: a deposit then means one that always comes back
    const refundedDeposit = !!config.proposal_deposit && /[1-9]/.test(config.proposal_deposit.amount);
    return refundedDeposit
        ? `Proposals cost nothing here: the deposit always comes back, so anyone who can submit can fill ${slots}.`
        : `Proposals are free: anyone who can submit can fill ${slots}.`;
};

const DESTINATIONS: SelectChoice<DaoRulesDraft['costDestination']>[] = [
    {value: 'BURN', label: 'Burned'},
    {value: 'TREASURY', label: "The DAO's treasury"},
];
const REFUNDS: SelectChoice<DaoRulesDraft['refundPolicy']>[] = [
    {value: 'ALWAYS', label: 'Always'},
    {value: 'ONLY_PASSED', label: 'Only if it passes'},
    {value: 'NEVER', label: 'Never'},
];
const labelOf = <T extends string>(choices: SelectChoice<T>[], value: T): string => choices.find((c) => c.value === value)?.label ?? value;

const NUMBER = /^\d+(\.\d+)?$/;
const UNITS: DaoDurationUnit[] = ['hours', 'days'];
/** A duration field's unit key. */
const unitKeyOf = (key: 'votingDays' | 'expeditedDays') => (key === 'votingDays' ? 'votingUnit' : 'expeditedUnit');
/** A duration field as read-only text ("1 hour", "7 days"); the typed text when it is not a number. */
const durationFieldText = (value: string, unit?: DaoDurationUnit): string => {
    const seconds = durationFieldSeconds(value, unit);
    return seconds === undefined ? value : durationText(seconds);
};

/** The edited dot, the label, its ⓘ, the field, "Edited · was …" under it and its error. */
const FieldShell = ({label, htmlFor, tip, edited, was, error, children, testId}: {
    label: string;
    htmlFor?: string;
    tip?: ReactNode;
    edited: boolean;
    was?: string;
    error?: string;
    children: ReactNode;
    testId?: string;
}) => (
    <Flex direction="column" gap="6px" minW="0" data-testid={testId} data-edited={edited ? '' : undefined}>
        <Flex align="center" gap="6px" minW="0">
            {edited && <chakra.span w="7px" h="7px" flex="none" borderRadius="full" bg="hg.warning" title="Edited" aria-hidden/>}
            <chakra.label htmlFor={htmlFor} fontSize="14px" fontWeight="600" whiteSpace="nowrap" overflow="hidden" textOverflow="ellipsis">{label}</chakra.label>
            {tip && <InfoTip label={`About ${label}`} align="start">{tip}</InfoTip>}
        </Flex>
        {children}
        {edited && was !== undefined && <chakra.span fontSize="12px" color="hg.warning" data-testid="rules-was">Edited · was {was}</chakra.span>}
        {error && <chakra.span fontSize="13px" color="hg.danger" role="alert" data-testid="rules-field-error">{error}</chakra.span>}
    </Flex>
);

/** A number box with its unit inside (and an optional word before the value, "more than"). */
const NumberBox = ({id, value, onChange, unit, prefix, invalid, testId}: {
    id: string; value: string; onChange: (v: string) => void; unit: string; prefix?: string; invalid?: boolean; testId?: string;
}) => (
    <Flex align="center" gap="8px" h="44px" px="12px" bg="hg.inset" borderWidth="1px" borderColor={invalid ? 'hg.danger' : 'hg.hairline'} borderRadius="hg.md" minW="0" _focusWithin={{borderColor: 'app.border'}}>
        {prefix && <chakra.span fontSize="13px" color="fg.muted" flex="none">{prefix}</chakra.span>}
        <chakra.input
            id={id}
            inputMode="decimal"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={invalid || undefined}
            flex="1"
            minW="0"
            border="0"
            outline="none"
            bg="transparent"
            color="fg"
            fontSize="15px"
            fontWeight="500"
            data-testid={testId}
        />
        <chakra.span fontSize="13px" color="fg.muted" flex="none" whiteSpace="nowrap">{unit}</chakra.span>
    </Flex>
);

/** A duration: its number and, inside the box, its unit (hours or days). */
const DurationBox = ({id, value, onChange, unit, onUnit, unitLabel, invalid, testId, unitTestId}: {
    id: string; value: string; onChange: (v: string) => void; unit: DaoDurationUnit; onUnit: (u: DaoDurationUnit) => void; unitLabel: string; invalid?: boolean; testId?: string; unitTestId?: string;
}) => (
    <Flex align="center" gap="8px" h="44px" ps="12px" pe="4px" bg="hg.inset" borderWidth="1px" borderColor={invalid ? 'hg.danger' : 'hg.hairline'} borderRadius="hg.md" minW="0" _focusWithin={{borderColor: 'app.border'}}>
        <chakra.input
            id={id}
            inputMode="decimal"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={invalid || undefined}
            flex="1"
            minW="0"
            border="0"
            outline="none"
            bg="transparent"
            color="fg"
            fontSize="15px"
            fontWeight="500"
            data-testid={testId}
        />
        <chakra.select
            value={unit}
            onChange={(e) => onUnit(e.target.value as DaoDurationUnit)}
            aria-label={unitLabel}
            flex="none"
            h="36px"
            px="8px"
            border="0"
            borderRadius="hg.sm"
            bg="transparent"
            color="fg.muted"
            fontSize="13px"
            cursor="pointer"
            _focusVisible={{outline: '2px solid', outlineColor: 'app.border'}}
            data-testid={unitTestId}
        >
            {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
        </chakra.select>
    </Flex>
);

const Group = ({title, aside, children, testId}: {title: string; aside?: ReactNode; children: ReactNode; testId?: string}) => (
    <chakra.fieldset m="0" p="0" border="0" minW="0" display="flex" flexDirection="column" gap="12px" data-testid={testId}>
        <Flex as="legend" align="center" gap="12px" w="100%" p="0" minH="28px">
            <chakra.span fontSize="15px" fontWeight="700">{title}</chakra.span>
            {aside && <><chakra.span flex="1"/>{aside}</>}
        </Flex>
        {children}
    </chakra.fieldset>
);

/**
 * The rules of a DAO: preset cards on top that fill every field, then every field, always visible, under five
 * headings (Voting · Expedited · Who can propose · Proposal cost · Deposit). Editing keeps the preset picked and marks
 * what changed ("Edited · was …", a bar with Reset). Fields that do not apply hide (expedite off, no cost, no deposit
 * or a deposit always returned); the hidden ones follow the visible ones when the config is built, so no error ever
 * points at a hidden field. Reused by the Create-DAO flow and by the DAO app's change-the-rules action; it reads no
 * data itself: the host passes the coins.
 */
export const DaoRulesForm = ({
    presetId, rules, onChange, params, voters, stake, currentRules, presets: givenPresets, baselineId, coins, suggestedCoins, denoms, depositDenom, supplyOf, tickerOf, decimalsOf,
    nativeDenom, error, coinPresentation = 'auto',
}: DaoRulesFormProps) => {
    const uid = useId();
    const fid = (f: string) => `${uid}-${f}`;
    const presets = givenPresets ?? daoRulesPresets({stake, depositDenom, supplyOf});
    const picked = presets.find((p) => p.id === presetId);
    const baseline = presets.find((p) => p.id === (baselineId ?? presetId));
    const edits = baseline ? rulesEdits(rules, baseline.rules, nativeDenom) : [];
    const edited = (f: DaoRulesField) => edits.includes(f);
    const visible = visibleRulesFields(rules);
    const allErrors = rulesFieldErrors(rules, {params, decimalsOf, nativeDenom, tickerOf, stake, currentRules});
    const errorOf = (f: DaoRulesField): string | undefined => (visible.includes(f) ? allErrors[f] : undefined);
    const fieldErrorCount = visible.filter((f) => allErrors[f]).length;

    const parsed = rulesToConfig(rules, {params, decimalsOf, nativeDenom, stake, currentRules});
    const config = 'config' in parsed ? parsed.config : undefined;
    const free = config && freeProposalsWarning(config, params.max_open_proposals) !== null ? config : undefined;

    const set = (patch: Partial<DaoRulesDraft>) => onChange(presetId, {...rules, ...patch});
    const pct = (v: string) => `${v.trim()} %`;
    const coinText = (amount: string, denom: string) => (rulesAmountSet(amount) ? `${prettyAmount(amount.trim())} ${tickerOf(denom || nativeDenom)}` : 'none');
    const base = baseline?.rules;
    const stakers = voters === 'members' ? 'Members only' : 'Stakers only';

    let periodBounds = '1 hour to 90 days.';
    try {
        periodBounds = `Between ${durationText(durationSeconds(params.min_voting_period))} and ${durationText(durationSeconds(params.max_voting_period))}.`;
    } catch {
        // unreadable params: the generic line stays
    }

    // turning expedite on shows its fields: bring them up to the visible ones first, so they open valid
    const toggleExpedite = () => {
        if (rules.allowExpedite) { set({allowExpedite: false}); return; }
        const below = (v: string, floor: string) => !NUMBER.test(v.trim()) || (NUMBER.test(floor.trim()) && new BigNumber(v.trim()).isLessThan(floor.trim()));
        const expedited = durationFieldSeconds(rules.expeditedDays, rules.expeditedUnit);
        const voting = durationFieldSeconds(rules.votingDays, rules.votingUnit);
        const longer = expedited === undefined || (voting !== undefined && expedited > voting);
        set({
            allowExpedite: true,
            expediteQuorumPct: below(rules.expediteQuorumPct, rules.quorumPct) ? rules.quorumPct : rules.expediteQuorumPct,
            expediteThresholdPct: below(rules.expediteThresholdPct, rules.thresholdPct) ? rules.thresholdPct : rules.expediteThresholdPct,
            ...(longer ? {expeditedDays: rules.votingDays, expeditedUnit: rules.votingUnit} : {}),
        });
    };

    const options = coins ?? (denoms ?? [nativeDenom]).map((d) => unknownCoinOption(d, tickerOf(d)));
    const fallback = (denom: string) => unknownCoinOption(denom, tickerOf(denom));
    const depositDefault = depositDenom ?? (coins ? nativeDenom : (denoms?.[0] ?? nativeDenom));
    const costDefault = coins ? nativeDenom : (denoms?.[0] ?? nativeDenom);

    const coinField = (kind: 'cost' | 'deposit') => {
        const amountKey = kind === 'cost' ? 'costAmount' : 'depositAmount';
        const denomKey = kind === 'cost' ? 'costDenom' : 'depositDenom';
        const fallbackDenom = kind === 'cost' ? costDefault : depositDefault;
        const denom = rules[denomKey] || fallbackDenom;
        const name = kind === 'cost' ? 'Proposal cost' : 'Proposal deposit';
        const err = errorOf(kind);
        return (
            <FieldShell
                label="Amount"
                htmlFor={fid(amountKey)}
                tip={kind === 'cost' ? 'Paid when a proposal is submitted, never returned.' : 'Put down when a proposal is submitted, held while it is voted on.'}
                edited={edited(kind)}
                was={base ? coinText(base[amountKey], base[denomKey]) : undefined}
                error={err}
                testId={`rules-${kind}`}
            >
                <Flex align="center" gap="8px" h="44px" ps="12px" pe="4px" bg="hg.inset" borderWidth="1px" borderColor={err ? 'hg.danger' : 'hg.hairline'} borderRadius="hg.md" minW="0" _focusWithin={{borderColor: 'app.border'}}>
                    <chakra.input
                        id={fid(amountKey)}
                        inputMode="decimal"
                        placeholder="0 = none"
                        aria-label={`${name} amount`}
                        value={rules[amountKey]}
                        // the coin shown is the one sent: an amount typed on the default coin keeps that coin
                        onChange={(e) => set({[amountKey]: e.target.value, ...(rules[denomKey] ? {} : {[denomKey]: fallbackDenom})} as Partial<DaoRulesDraft>)}
                        aria-invalid={err ? true : undefined}
                        flex="1"
                        minW="0"
                        border="0"
                        outline="none"
                        bg="transparent"
                        color="fg"
                        fontSize="15px"
                        fontWeight="500"
                        data-testid={`rules-${amountKey}`}
                    />
                    <CoinPicker
                        variant="inline"
                        value={denom}
                        onChange={(d) => set({[denomKey]: d} as Partial<DaoRulesDraft>)}
                        options={options}
                        pinned={coins ? suggestedCoins : undefined}
                        pinCurrent={!!coins}
                        compare={coins ? undefined : null}
                        fallback={fallback}
                        ariaLabel={`${name} coin`}
                        presentation={coinPresentation}
                        testId={`rules-${kind}-coin`}
                    />
                </Flex>
            </FieldShell>
        );
    };

    const selectField = <K extends 'costDestination' | 'refundPolicy' | 'keptDepositDestination'>(key: K, label: string, tip: string, choices: SelectChoice<DaoRulesDraft[K]>[]) => (
        <FieldShell label={label} htmlFor={fid(key)} tip={tip} edited={edited(key)} was={base ? labelOf(choices, base[key]) : undefined} testId={`rules-${key}`}>
            <Select<DaoRulesDraft[K]> id={fid(key)} value={rules[key]} choices={choices} onChange={(v) => set({[key]: v} as Partial<DaoRulesDraft>)} testId={`rules-${key}-select`}/>
        </FieldShell>
    );

    const numberField = (key: 'quorumPct' | 'thresholdPct' | 'votingDays' | 'expeditedDays' | 'expediteQuorumPct' | 'expediteThresholdPct', label: string, tip: string, unit = '', prefix?: string) => {
        const unitKey = key === 'votingDays' || key === 'expeditedDays' ? unitKeyOf(key) : undefined;
        return (
            <FieldShell label={label} htmlFor={fid(key)} tip={tip} edited={edited(key)} was={base ? (unitKey ? durationFieldText(base[key], base[unitKey]) : pct(base[key])) : undefined} error={errorOf(key)} testId={`rules-${key}`}>
                {unitKey ? (
                    <DurationBox
                        id={fid(key)}
                        value={rules[key]}
                        onChange={(v) => set({[key]: v} as Partial<DaoRulesDraft>)}
                        unit={rules[unitKey] ?? 'days'}
                        onUnit={(u) => set({[unitKey]: u} as Partial<DaoRulesDraft>)}
                        unitLabel={`${label} unit`}
                        invalid={!!errorOf(key)}
                        testId={`rules-${key}-input`}
                        unitTestId={`rules-${key}-unit`}
                    />
                ) : (
                    <NumberBox id={fid(key)} value={rules[key]} onChange={(v) => set({[key]: v} as Partial<DaoRulesDraft>)} unit={unit} prefix={prefix} invalid={!!errorOf(key)} testId={`rules-${key}-input`}/>
                )}
            </FieldShell>
        );
    };

    const segment = (selected: boolean, text: string, onPick: () => void, testId: string) => (
        <chakra.button
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={onPick}
            flex="1"
            h="44px"
            borderRadius="10px"
            fontSize="14px"
            fontWeight="600"
            cursor="pointer"
            color={selected ? 'app.contrast' : 'fg.muted'}
            bg={selected ? 'app.solid' : 'transparent'}
            _focusVisible={{outline: '2px solid', outlineColor: 'app.border'}}
            data-testid={testId}
        >
            {text}
        </chakra.button>
    );

    return (
        <Flex direction="column" gap="22px" data-testid="rules-form">
            <Flex direction="column" gap="10px">
                <Flex align="baseline" gap="10px" wrap="wrap">
                    <chakra.span fontSize="14px" fontWeight="600">Start from a preset</chakra.span>
                    <chakra.span fontSize="12px" color="hg.text.faint">Fills every field below</chakra.span>
                </Flex>
                <SimpleGrid columns={{base: 1, md: presets.length === 4 ? 2 : presets.length}} gap="10px" role="radiogroup" aria-label="Rules preset">
                    {presets.map((p) => {
                        const checked = picked?.id === p.id;
                        const cardEdited = checked && rulesEdits(rules, p.rules, nativeDenom).length > 0;
                        return (
                            <chakra.div key={p.id} position="relative" minW="0">
                                <chakra.button
                                    type="button"
                                    role="radio"
                                    aria-checked={checked}
                                    onClick={() => onChange(p.id, p.rules)}
                                    w="100%"
                                    display="flex"
                                    flexDirection="column"
                                    alignItems="flex-start"
                                    gap="3px"
                                    textAlign="start"
                                    p="12px 14px"
                                    pe={p.tip ? '40px' : '14px'}
                                    minH="64px"
                                    borderRadius="hg.md"
                                    borderWidth="1px"
                                    borderColor={checked ? 'app.border' : 'hg.hairline'}
                                    bg={checked ? 'app.subtle' : 'hg.card'}
                                    cursor="pointer"
                                    _focusVisible={{outline: '2px solid', outlineColor: 'app.border'}}
                                    data-testid={`preset-${p.id}`}
                                    data-checked={checked ? '' : undefined}
                                >
                                    <Flex align="center" gap="8px" minW="0" maxW="100%">
                                        <chakra.strong fontSize="15px" whiteSpace="nowrap" overflow="hidden" textOverflow="ellipsis">{p.name}</chakra.strong>
                                        {cardEdited && (
                                            <chakra.span flex="none" fontSize="11px" fontWeight="700" px="7px" py="1px" borderRadius="hg.pill" color="hg.warning" borderWidth="1px" borderColor="hg.warning" data-testid="preset-edited">Edited</chakra.span>
                                        )}
                                    </Flex>
                                    <chakra.span fontSize="13px" color="fg.muted">{p.line}</chakra.span>
                                </chakra.button>
                                {p.tip && (
                                    <chakra.span position="absolute" top="10px" right="10px">
                                        <InfoTip label={`About ${p.name}`} testId={`preset-${p.id}-tip`}>{p.tip}</InfoTip>
                                    </chakra.span>
                                )}
                            </chakra.div>
                        );
                    })}
                </SimpleGrid>
                {baseline && edits.length > 0 && (
                    <Flex align="center" gap="10px" wrap="wrap" px="12px" py="8px" borderRadius="hg.md" bg="hg.inset" data-testid="rules-edited">
                        <chakra.span w="7px" h="7px" flex="none" borderRadius="full" bg="hg.warning" aria-hidden/>
                        <chakra.span fontSize="13px" flex="1" minW="0">
                            {baseline.editedFrom ?? <>Edited from <chakra.strong>{baseline.name}</chakra.strong></>} · {edits.length} field{edits.length === 1 ? '' : 's'}
                        </chakra.span>
                        <chakra.button
                            type="button"
                            onClick={() => onChange(baseline.id, baseline.rules)}
                            minH="44px"
                            px="10px"
                            color="hg.link"
                            fontSize="13px"
                            fontWeight="600"
                            cursor="pointer"
                            data-testid="rules-reset-preset"
                        >
                            {baseline.resetLabel ?? `Reset to ${baseline.name}`}
                        </chakra.button>
                    </Flex>
                )}
            </Flex>

            <Group title="Voting" testId="rules-group-voting">
                <SimpleGrid columns={{base: 1, md: 3}} gap="14px">
                    {numberField('quorumPct', DAO_RULE_NAMES.turnout, `Quorum: the share of all ${voters} that must vote.`, '% of all')}
                    {numberField('thresholdPct', DAO_RULE_NAMES.yes, 'Threshold: yes must be more than this share of the yes and no votes.', '% of yes + no', 'more than')}
                    {numberField('votingDays', DAO_RULE_NAMES.votingTime, periodBounds)}
                </SimpleGrid>
            </Group>

            <Group
                title="Expedited"
                testId="rules-group-expedited"
                aside={(
                    <chakra.label display="inline-flex" alignItems="center" gap="10px" minH="44px" cursor="pointer" fontSize="13px" color="fg.muted">
                        {edited('allowExpedite') && <chakra.span w="7px" h="7px" borderRadius="full" bg="hg.warning" title="Edited" aria-hidden/>}
                        Allow expedited proposals
                        <chakra.button
                            type="button"
                            role="switch"
                            aria-checked={rules.allowExpedite}
                            aria-label="Allow expedited proposals"
                            onClick={toggleExpedite}
                            w="44px"
                            h="26px"
                            p="3px"
                            borderRadius="full"
                            display="inline-flex"
                            justifyContent={rules.allowExpedite ? 'flex-end' : 'flex-start'}
                            bg={rules.allowExpedite ? 'app.solid' : 'hg.inset'}
                            borderWidth="1px"
                            borderColor="hg.hairline"
                            cursor="pointer"
                            _focusVisible={{outline: '2px solid', outlineColor: 'app.border'}}
                            data-testid="rules-expedite-switch"
                        >
                            <chakra.span w="18px" h="18px" borderRadius="full" bg={rules.allowExpedite ? 'app.contrast' : 'fg.muted'}/>
                        </chakra.button>
                    </chakra.label>
                )}
            >
                {edited('allowExpedite') && base && <chakra.span fontSize="12px" color="hg.warning" data-testid="rules-was">Edited · was {base.allowExpedite ? 'on' : 'off'}</chakra.span>}
                {rules.allowExpedite ? (
                    <SimpleGrid columns={{base: 1, md: 3}} gap="14px">
                        {numberField('expeditedDays', DAO_RULE_NAMES.expeditedVotingTime, 'A shorter vote that settles as soon as enough of all voters agree. At most the voting duration.')}
                        {numberField('expediteQuorumPct', DAO_RULE_NAMES.turnout, `Expedite quorum: the share of all ${voters} that must vote. At least the normal turnout.`, '% of all')}
                        {numberField('expediteThresholdPct', DAO_RULE_NAMES.yes, `Expedite threshold: yes must be more than this share of all ${voters}. At least the normal yes share.`, '% of all', 'more than')}
                    </SimpleGrid>
                ) : (
                    <chakra.span fontSize="13px" color="hg.text.faint" data-testid="rules-expedite-off">Off: every proposal runs the full voting duration.</chakra.span>
                )}
            </Group>

            <Group
                title="Who can propose"
                testId="rules-group-propose"
                aside={<InfoTip label="About Who can propose">{`${stakers}: only ${voters === 'members' ? 'members' : 'stakers'} can submit. Anyone: any address can, and people can ask to join.`}</InfoTip>}
            >
                <Flex p="3px" gap="3px" borderRadius="12px" bg="hg.inset" borderWidth="1px" borderColor="hg.hairline" role="radiogroup" aria-label="Who can submit" maxW="420px">
                    {segment(!rules.openSubmission, stakers, () => set({openSubmission: false}), 'rules-submit-voters')}
                    {segment(rules.openSubmission, 'Anyone', () => set({openSubmission: true}), 'rules-submit-anyone')}
                </Flex>
                {edited('openSubmission') && base && <chakra.span fontSize="12px" color="hg.warning" data-testid="rules-was">Edited · was {base.openSubmission ? 'Anyone' : stakers}</chakra.span>}
            </Group>

            <Group title="Proposal cost" testId="rules-group-cost">
                <SimpleGrid columns={{base: 1, md: 2}} gap="14px">
                    {coinField('cost')}
                    {visible.includes('costDestination') && selectField('costDestination', 'Goes to', 'Where the cost goes.', DESTINATIONS)}
                </SimpleGrid>
            </Group>

            <Group title="Deposit" testId="rules-group-deposit">
                <SimpleGrid columns={{base: 1, md: 2}} gap="14px">
                    {coinField('deposit')}
                    {visible.includes('refundPolicy') && selectField('refundPolicy', 'Returned', 'When the proposer gets the deposit back.', REFUNDS)}
                    {visible.includes('keptDepositDestination') && selectField('keptDepositDestination', 'Kept deposits go to', 'Where a deposit goes when it is not returned.', DESTINATIONS)}
                </SimpleGrid>
            </Group>

            {error && fieldErrorCount === 0 && <Notice status="danger" title="Check the rules">{error}</Notice>}
            {free && <Notice status="warning"><chakra.span data-testid="free-proposals">{freeProposalsLine(free, params.max_open_proposals)}</chakra.span></Notice>}
        </Flex>
    );
};

