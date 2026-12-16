'use client';

import {useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode} from 'react';
import {Badge, chakra, CloseButton, Dialog, Flex, Portal} from '@chakra-ui/react';
import {LuCheck, LuChevronDown, LuSearch} from 'react-icons/lu';
import {TokenLogo} from './token-logo';
import {hgVariant} from '../theme/variants';
import {orderCoins, searchCoins, type CoinOption, type CoinPin} from '../utils/coin-options';

export type CoinPickerSize = 'sm' | 'md' | 'lg';

export interface CoinPickerProps {
    /** The picked denom ('' = none). It is always listed, even when `options` leaves it out. */
    value: string;
    onChange: (denom: string, option: CoinOption) => void;
    /** Every coin the picker may offer (build them with `buildCoinOptions` / `useCoinOptions`, or by hand). */
    options: CoinOption[];
    /** Coins on top, under the "Suggested" heading, in this order, then a divider. */
    pinned?: CoinPin[];
    /** Move the picked coin up as "Set now" when it isn't pinned. Default true when `pinned` is given. */
    pinCurrent?: boolean;
    /** The order of the other coins. Default A–Z by name; `null` keeps the order of `options` (e.g. by amount held). */
    compare?: ((a: CoinOption, b: CoinOption) => number) | null;
    /** The option of a denom `options` lacks (the picked one, a pinned one). */
    fallback?: (denom: string) => CoinOption;
    /** A visible label above the field (`field` variant). */
    label?: string;
    /** The accessible name when there is no visible label, e.g. "Proposal cost coin". */
    ariaLabel?: string;
    /** The search box: on, off, or `auto` (on from 8 coins). Default `auto`. */
    search?: boolean | 'auto';
    /** Show each option's `balance` on the right. Default false. */
    showBalance?: boolean;
    /** Show logos (a letter disc when a coin has none). Default true. */
    showLogo?: boolean;
    /** Show the type pill (Native / Factory / IBC / LP). Default true. */
    showType?: boolean;
    size?: CoinPickerSize;
    /** `field`: a full-width select. `inline`: a compact coin button that sits inside an amount box. */
    variant?: 'field' | 'inline';
    /** `popover` under the field, `sheet` from the bottom, or `auto` (a sheet on a phone). Default `auto`. */
    presentation?: 'auto' | 'popover' | 'sheet';
    /** The most rows drawn at once; the rest is found by searching. Default 100. */
    limit?: number;
    disabled?: boolean;
    invalid?: boolean;
    /** The trigger's text with nothing picked. Default "Pick a coin". */
    placeholder?: string;
    /** The headings of the two parts. */
    groupLabels?: {pinned?: string; rest?: string};
    /** The trigger's id (so a `<label for>` can name it). */
    id?: string;
    /** The trigger's test id; options get `<testId>-option-<denom>`, the list `<testId>-list`. */
    testId?: string;
}

const PHONE = '(max-width: 47.99em)';
const hasMatchMedia = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function';
const subscribePhone = (onChange: () => void) => {
    if (!hasMatchMedia()) return () => {};
    const query = window.matchMedia(PHONE);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
};
const isPhone = () => hasMatchMedia() && window.matchMedia(PHONE).matches;

/** Whether the screen is phone-sized (false on the server and where `matchMedia` is missing). */
const useIsPhone = (): boolean => useSyncExternalStore(subscribePhone, isPhone, () => false);

const TRIGGER_H: Record<CoinPickerSize, string> = {sm: '36px', md: '44px', lg: '52px'};
const INLINE_H: Record<CoinPickerSize, string> = {sm: '32px', md: '36px', lg: '44px'};
const LOGO: Record<CoinPickerSize, number> = {sm: 20, md: 22, lg: 26};

/** The first letter of a coin in a disc of the app tint: drawn when the coin has no logo, or its logo fails. */
const LetterDisc = ({ticker, size}: {ticker: string; size: number}) => (
    <chakra.span
        aria-hidden
        w={`${size}px`}
        h={`${size}px`}
        flex="none"
        borderRadius="full"
        bg="app.subtle"
        borderWidth="1px"
        borderColor="app.border"
        color="hg.link"
        fontWeight="800"
        fontSize={`${Math.round(size / 2.2)}px`}
        display="inline-flex"
        alignItems="center"
        justifyContent="center"
        data-testid="coin-letter"
    >
        {(ticker.charAt(0) || '?').toUpperCase()}
    </chakra.span>
);

const CoinLogo = ({option, size}: {option: Pick<CoinOption, 'logo' | 'ticker'>; size: number}) =>
    option.logo
        ? <TokenLogo src={option.logo} symbol={option.ticker} size={`${size}px`} flex="none" customFallback={<LetterDisc ticker={option.ticker} size={size}/>}/>
        : <LetterDisc ticker={option.ticker} size={size}/>;

const Pill = ({children}: {children: ReactNode}) => (
    <Badge variant={hgVariant('neutral')} size="sm" borderRadius="hg.pill" flex="none">{children}</Badge>
);

const Heading = ({children}: {children: ReactNode}) => (
    <chakra.span px="10px" pt="8px" pb="4px" fontSize="11px" fontWeight="700" letterSpacing="0.1em" textTransform="uppercase" color="hg.text.faint" role="presentation">
        {children}
    </chakra.span>
);

/**
 * One coin field for every app: a trigger with the coin's logo and ticker, and a searchable list (a popover on a
 * wide screen, a bottom sheet on a phone) with pinned coins on top. It knows no data: the host passes the options
 * (see `buildCoinOptions`, `orderCoins` and `useCoinOptions`), whose balances, badges and disabled reasons it draws.
 */
export const CoinPicker = ({
    value, onChange, options, pinned, pinCurrent, compare, fallback, label, ariaLabel, search = 'auto', showBalance = false, showLogo = true,
    showType = true, size = 'md', variant = 'field', presentation = 'auto', limit = 100, disabled, invalid, placeholder = 'Pick a coin',
    groupLabels, id, testId,
}: CoinPickerProps) => {
    const [open, setOpen] = useState(false);
    const [term, setTerm] = useState('');
    const [active, setActive] = useState(0);
    const phone = useIsPhone();
    const root = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const baseId = useId();
    const listId = `${baseId}-list`;
    const mode = presentation === 'auto' ? (phone ? 'sheet' : 'popover') : presentation;

    const ordered = orderCoins({options, pinned, current: value, pinCurrent: pinCurrent ?? (pinned !== undefined && pinned.length > 0), compare, fallback});
    const total = ordered.pinned.length + ordered.rest.length;
    const searchOn = search === 'auto' ? total >= 8 : search;
    const matchPinned = searchCoins(ordered.pinned, searchOn ? term : '');
    const matchRest = searchCoins(ordered.rest, searchOn ? term : '');
    const shownRest = matchRest.slice(0, Math.max(0, limit - matchPinned.length));
    const rows = [...matchPinned, ...shownRest];
    const hidden = matchRest.length - shownRest.length;
    const activeIndex = Math.min(active, Math.max(rows.length - 1, 0));
    const selected = [...ordered.pinned, ...ordered.rest].find((o) => o.denom === value);
    const name = label ?? ariaLabel ?? 'Coin';

    const close = (refocus = true) => {
        setOpen(false);
        setTerm('');
        setActive(0);
        if (refocus) trigger.current?.focus();
    };
    const openList = () => {
        if (disabled) return;
        const at = rows.findIndex((o) => o.denom === value);
        setActive(at >= 0 ? at : 0);
        setOpen(true);
    };
    const pick = (option: CoinOption) => {
        if (option.disabledReason) return;
        onChange(option.denom, option);
        close();
    };

    // Without a search box nothing in the popover takes focus: move it to the list so the arrows, Enter and Escape work
    useEffect(() => {
        if (open && mode === 'popover' && !searchOn) list.current?.focus();
    }, [open, mode, searchOn]);

    // a click anywhere else closes the popover (the sheet has its own backdrop)
    useEffect(() => {
        if (!open || mode !== 'popover') return;
        const away = (e: Event) => {
            if (root.current && !root.current.contains(e.target as Node)) {
                setOpen(false);
                setTerm('');
                setActive(0);
            }
        };
        document.addEventListener('pointerdown', away);
        return () => document.removeEventListener('pointerdown', away);
    }, [open, mode]);

    const move = (to: number) => {
        if (rows.length === 0) return;
        const next = Math.max(0, Math.min(rows.length - 1, to));
        setActive(next);
        list.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView?.({block: 'nearest'});
    };
    const onKeyDown = (e: KeyboardEvent) => {
        switch (e.key) {
            case 'ArrowDown': e.preventDefault(); move(activeIndex + 1); break;
            case 'ArrowUp': e.preventDefault(); move(activeIndex - 1); break;
            case 'Home': if (!searchOn) { e.preventDefault(); move(0); } break;
            case 'End': if (!searchOn) { e.preventDefault(); move(rows.length - 1); } break;
            case 'Enter': e.preventDefault(); if (rows[activeIndex]) pick(rows[activeIndex]); break;
            case 'Escape': e.preventDefault(); e.stopPropagation(); close(); break;
        }
    };

    const optionId = (i: number) => `${baseId}-o-${i}`;
    const rowH = mode === 'sheet' ? '56px' : '48px';
    const row = (o: CoinOption, i: number) => {
        const isSelected = o.denom === value;
        const off = !!o.disabledReason;
        return (
            <chakra.div
                key={o.denom}
                id={optionId(i)}
                role="option"
                aria-selected={isSelected}
                aria-disabled={off || undefined}
                data-index={i}
                data-testid={testId ? `${testId}-option-${o.denom}` : undefined}
                onClick={() => pick(o)}
                onPointerMove={() => { if (i !== activeIndex) setActive(i); }}
                display="flex"
                alignItems="center"
                gap="12px"
                minH={rowH}
                px="10px"
                py="6px"
                borderRadius="10px"
                cursor={off ? 'not-allowed' : 'pointer'}
                opacity={off ? 0.55 : 1}
                bg={i === activeIndex ? 'hg.hoverFill' : isSelected ? 'app.subtle' : 'transparent'}
            >
                {showLogo && <CoinLogo option={o} size={32}/>}
                <Flex direction="column" gap="2px" flex="1" minW="0">
                    <Flex align="center" gap="8px" minW="0">
                        <chakra.strong fontSize="15px" flex="none">{o.ticker}</chakra.strong>
                        {o.name !== o.ticker && <chakra.span fontSize="13px" color="fg.muted" truncate>{o.name}</chakra.span>}
                        {showType && o.type && <Pill>{o.type}</Pill>}
                        {o.badges?.map((b) => <Pill key={b}>{b}</Pill>)}
                    </Flex>
                    {(o.disabledReason || o.note) && (
                        <chakra.span fontSize="12px" color={off ? 'hg.warning' : 'hg.text.faint'}>{o.disabledReason ?? o.note}</chakra.span>
                    )}
                </Flex>
                {showBalance && o.balance !== undefined && (
                    <chakra.span fontSize="14px" fontWeight="500" color="fg.muted" flex="none" data-testid="coin-balance">{o.balance}</chakra.span>
                )}
                {isSelected && <chakra.span color="hg.link" flex="none" display="inline-flex"><LuCheck size={16} aria-hidden/></chakra.span>}
            </chakra.div>
        );
    };

    const body = (
        <Flex direction="column" minH="0" onKeyDown={onKeyDown}>
            {searchOn && (
                <chakra.div p="10px" borderBottomWidth="1px" borderColor="hg.hairline">
                    <chakra.label display="flex" alignItems="center" gap="8px" h="40px" px="10px" borderRadius="10px" bg="hg.inset" borderWidth="1px" borderColor="hg.hairline" color="hg.text.faint">
                        <LuSearch size={16} aria-hidden/>
                        <chakra.input
                            aria-label="Search coins"
                            placeholder="Search by name or ticker"
                            value={term}
                            onChange={(e) => { setTerm(e.target.value); setActive(0); }}
                            // a phone keyboard would cover the list: focus the search only on a wide screen
                            autoFocus={mode === 'popover' && !phone}
                            role="combobox"
                            aria-expanded
                            aria-controls={listId}
                            aria-activedescendant={rows.length > 0 ? optionId(activeIndex) : undefined}
                            flex="1"
                            minW="0"
                            border="0"
                            outline="none"
                            bg="transparent"
                            color="fg"
                            fontSize="14px"
                            fontWeight="500"
                            data-testid={testId ? `${testId}-search` : undefined}
                        />
                    </chakra.label>
                </chakra.div>
            )}
            <chakra.div
                ref={list}
                id={listId}
                role="listbox"
                aria-label={name}
                tabIndex={searchOn ? -1 : 0}
                aria-activedescendant={!searchOn && rows.length > 0 ? optionId(activeIndex) : undefined}
                display="flex"
                flexDirection="column"
                p="6px"
                maxH={mode === 'sheet' ? '60vh' : '360px'}
                overflowY="auto"
                // at the end of the list, the wheel / swipe stops here instead of scrolling the page or drawer behind
                overscrollBehavior="contain"
                outline="none"
                data-testid={testId ? `${testId}-list` : undefined}
            >
                {matchPinned.length > 0 && <Heading>{groupLabels?.pinned ?? 'Suggested'}</Heading>}
                {matchPinned.map((o, i) => row(o, i))}
                {matchPinned.length > 0 && shownRest.length > 0 && <chakra.div role="separator" h="1px" my="6px" mx="4px" bg="hg.hairline"/>}
                {matchPinned.length > 0 && shownRest.length > 0 && <Heading>{groupLabels?.rest ?? 'All coins'}</Heading>}
                {shownRest.map((o, i) => row(o, matchPinned.length + i))}
                {rows.length === 0 && (
                    <chakra.span py="18px" px="10px" textAlign="center" fontSize="14px" color="fg.muted">
                        {term.trim() ? `No coin matches "${term.trim()}".` : 'No coins to pick.'}
                    </chakra.span>
                )}
            </chakra.div>
            {hidden > 0 && (
                <chakra.div p="8px" borderTopWidth="1px" borderColor="hg.hairline" textAlign="center" fontSize="12px" color="hg.text.faint" data-testid={testId ? `${testId}-more` : undefined}>
                    Showing {rows.length} of {matchPinned.length + matchRest.length} coins. Search to see more.
                </chakra.div>
            )}
        </Flex>
    );

    const inline = variant === 'inline';
    const logoSize = LOGO[size];
    const triggerLabel = selected ? `${name}: ${selected.ticker}, ${selected.name}` : `${name}: none picked`;

    return (
        <chakra.div ref={root} position="relative" display={inline ? 'inline-flex' : 'flex'} flexDirection="column" gap="6px" flex={inline ? 'none' : undefined} minW="0" w={inline ? undefined : '100%'}>
            {label && !inline && <chakra.label htmlFor={id} fontSize="14px" fontWeight="600">{label}</chakra.label>}
            <chakra.button
                ref={trigger}
                id={id}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? listId : undefined}
                aria-label={triggerLabel}
                aria-invalid={invalid || undefined}
                title={selected ? `${selected.ticker} · ${selected.name}` : undefined}
                disabled={disabled}
                onClick={() => (open ? close() : openList())}
                onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); openList(); } }}
                display="inline-flex"
                alignItems="center"
                gap="8px"
                h={inline ? INLINE_H[size] : TRIGGER_H[size]}
                minH={inline ? undefined : TRIGGER_H[size]}
                w={inline ? undefined : '100%'}
                ps={selected && showLogo ? '6px' : '10px'}
                pe="10px"
                borderRadius={inline ? '10px' : 'hg.md'}
                borderWidth="1px"
                borderStyle={!selected && inline ? 'dashed' : 'solid'}
                borderColor={invalid ? 'hg.danger' : open ? 'app.border' : 'hg.hairline'}
                bg={inline ? 'hg.card' : 'hg.inset'}
                color="fg"
                fontSize={size === 'sm' ? '13px' : '14px'}
                fontWeight="600"
                cursor={disabled ? 'not-allowed' : 'pointer'}
                opacity={disabled ? 0.6 : 1}
                textAlign="start"
                _focusVisible={{outline: '2px solid', outlineColor: 'app.border', outlineOffset: '1px'}}
                data-testid={testId}
            >
                {selected ? (
                    <>
                        {showLogo && <CoinLogo option={selected} size={logoSize}/>}
                        <chakra.span flex="none">{selected.ticker}</chakra.span>
                        {!inline && selected.name !== selected.ticker && <chakra.span fontWeight="500" color="fg.muted" truncate flex="1" minW="0">{selected.name}</chakra.span>}
                        {!inline && selected.name === selected.ticker && <chakra.span flex="1"/>}
                    </>
                ) : (
                    <chakra.span color="fg.muted" flex={inline ? 'none' : '1'}>{placeholder}</chakra.span>
                )}
                <chakra.span color="hg.text.faint" display="inline-flex" flex="none"><LuChevronDown size={14} aria-hidden/></chakra.span>
            </chakra.button>

            {open && mode === 'popover' && (
                <chakra.div
                    position="absolute"
                    top="calc(100% + 6px)"
                    right={inline ? '0' : undefined}
                    left={inline ? undefined : '0'}
                    w={inline ? '360px' : '100%'}
                    minW={inline ? undefined : '300px'}
                    maxW="calc(100vw - 32px)"
                    zIndex="popover"
                    bg="hg.card"
                    borderWidth="1px"
                    borderColor="hg.hairline"
                    borderRadius="14px"
                    boxShadow="hg.popover"
                    overflow="hidden"
                    data-testid={testId ? `${testId}-popover` : undefined}
                >
                    {body}
                </chakra.div>
            )}

            {open && mode === 'sheet' && (
                <Dialog.Root open onOpenChange={(e) => { if (!e.open) close(false); }} placement="bottom" initialFocusEl={() => list.current} lazyMount unmountOnExit>
                    <Portal>
                        <Dialog.Backdrop bg="hg.backdrop"/>
                        <Dialog.Positioner>
                            <Dialog.Content
                                w="100%"
                                maxW={{base: '100%', md: '480px'}}
                                css={{'@media (max-width: 47.99em)': {marginBottom: 0}}}
                                bg="hg.card"
                                borderWidth="1px"
                                borderColor="hg.hairline"
                                borderRadius="24px 24px 0 0"
                                data-testid={testId ? `${testId}-sheet` : undefined}
                            >
                                <Dialog.Header px="16px" pt="16px" pb="4px" pe="56px">
                                    <Dialog.Title fontSize="17px" fontWeight="700">{name}</Dialog.Title>
                                </Dialog.Header>
                                <Dialog.Body px="6px" pt="0" pb="20px">{body}</Dialog.Body>
                                <Dialog.CloseTrigger asChild top="10px" insetEnd="10px">
                                    <CloseButton size="sm" aria-label="Close"/>
                                </Dialog.CloseTrigger>
                            </Dialog.Content>
                        </Dialog.Positioner>
                    </Portal>
                </Dialog.Root>
            )}
        </chakra.div>
    );
};
