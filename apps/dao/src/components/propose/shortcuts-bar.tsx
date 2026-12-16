'use client';

import {Button, chakra, Flex} from '@chakra-ui/react';
import {hgVariant} from '@bze/bze-ui-kit';
import type {Dao} from '@bze/bze-ui-kit';
import type {ProposerStatus} from '@/lib/propose/eligibility';
import {isLastMember, LAST_MEMBER_TEXT, shortcutApplies, shortcutLabel, type Shortcut} from '@/lib/propose/shortcuts';
import {NeutralNote} from './neutral-note';

interface Props {
    dao: Pick<Dao, 'name' | 'type' | 'members' | 'address' | 'config'>;
    wallet: string | null;
    /** Who may propose here: a DAO that cannot take a proposal (blocked) gets no shortcut. */
    status: Pick<ProposerStatus, 'kind'> | null;
    /** The shortcut the draft holds (the wallet's own members change is in the list), if any: it reads "Prefilled". */
    applied: Shortcut | null;
    /** The list has as many actions as a proposal may run: no button that would add one more. */
    full: boolean;
    onApply: (shortcut: Shortcut) => void;
}

const SHORTCUTS: readonly Shortcut[] = ['join', 'leave'];

/** The main card's title once a shortcut is in the draft: "Leave <DAO>" with a "Prefilled" pill. */
export const ShortcutApplied = ({shortcut, daoName}: {shortcut: Shortcut; daoName: string}) => (
    <Flex gap="10px" align="center" wrap="wrap" data-testid="shortcut-applied">
        <chakra.h2 m="0" fontSize="17px" fontWeight="700">{shortcutLabel(shortcut, daoName)}</chakra.h2>
        <chakra.span
            fontSize="12px" fontWeight="600" px="9px" py="3px" borderRadius="999px" whiteSpace="nowrap" borderWidth="1px"
            color={shortcut === 'join' ? 'app.fg' : 'hg.text.secondary'} bg={shortcut === 'join' ? 'app.subtle' : 'hg.inset'} borderColor={shortcut === 'join' ? 'app.border' : 'hg.hairline'}
        >
            Prefilled
        </chakra.span>
    </Flex>
);

/**
 * "Request to join" and "Leave" (board F4): one click fills the proposal with the wallet's own members change.
 * Each is shown only when that proposal could be submitted (`shortcutApplies`), so the last member is never
 * offered Leave. They sit in their own quiet "Shortcuts" section above the proposal card, so they read as
 * optional, not as part of the form. Once one is applied the section goes and the main card is titled with it
 * (`ShortcutApplied`).
 */
export const ShortcutsBar = ({dao, wallet, status, applied, full, onApply}: Props) => {
    if (applied !== null) return null;
    const offered = full ? [] : SHORTCUTS.filter((s) => shortcutApplies(s, dao, wallet, status));
    // board F4: the last member is told why there is no Leave
    const last = isLastMember(dao, wallet, status) ? <NeutralNote testId="shortcut-last-member">{LAST_MEMBER_TEXT}</NeutralNote> : null;
    if (offered.length === 0 && last === null) return null;

    return (
        <chakra.section
            aria-label="Shortcuts"
            bg="hg.inset"
            borderWidth="1px"
            borderColor="hg.hairline"
            borderRadius="16px"
            p={{base: '14px', md: '16px'}}
            display="flex"
            flexDirection="column"
            gap="10px"
            minW="0"
            data-testid="shortcuts-section"
        >
            <chakra.span fontSize="12px" fontWeight="700" letterSpacing="0.12em" textTransform="uppercase" color="hg.text.faint">Shortcuts</chakra.span>
            {offered.length > 0 && (
                <Flex direction="column" gap="8px" data-testid="shortcuts">
                    <Flex gap="10px" align="center" wrap="wrap">
                        {offered.map((s) => (
                            <Button key={s} variant={hgVariant('secondary')} size="sm" onClick={() => onApply(s)} data-testid={`shortcut-${s}`}>
                                {shortcutLabel(s, dao.name)}
                            </Button>
                        ))}
                    </Flex>
                    <chakra.span fontSize="12px" lineHeight="1.5" color="hg.text.faint">Optional: fills in the proposal with your own membership change. The members still vote on it.</chakra.span>
                </Flex>
            )}
            {last}
        </chakra.section>
    );
};
