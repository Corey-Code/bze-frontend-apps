'use client';

import {useId, type ReactNode, type Ref} from 'react';
import {Box, Button, chakra, Flex, Grid, VStack} from '@chakra-ui/react';
import {LuArrowUp, LuCheck} from 'react-icons/lu';
import {hgVariant} from '../theme/variants';

/** Where a step of a vertical wizard stands. */
export type WizardStepState = 'done' | 'active' | 'todo';

export interface WizardStepAction {
    label: ReactNode;
    onClick: () => void;
    disabled?: boolean;
    loading?: boolean;
}

const DISC = {flex: 'none', boxSize: '28px', borderRadius: 'full', display: 'inline-flex', alignItems: 'center', justifyContent: 'center'} as const;

export interface WizardStepProps {
    number: number;
    /** How many steps the wizard has: the eyebrow reads "Step N of M". Without it: "Step N". */
    total?: number;
    /** The step's name: the eyebrow of the open card and the label of its done row. */
    title: string;
    /** The question the open card asks (its heading). Default: the title. */
    question?: ReactNode;
    state: WizardStepState;
    /** The answer as a sentence, shown once the step is done. */
    summary?: ReactNode;
    /** Reopens a done step (the Edit button); leave it out while the answers can't change. */
    onEdit?: () => void;
    /** "Back" in the open card's footer; never shown on step 1. */
    onBack?: () => void;
    /** The open card's primary button. */
    action?: WizardStepAction;
    testId?: string;
    /** A done step hidden on a phone, because a "n steps done" row stands for it. */
    folded?: boolean;
    /** Which way the wizard moved to this step: data only, the host's styles slide on it. */
    direction?: 'forward' | 'back';
    /** The class that slides the open card in (the host owns the animation). */
    className?: string;
    sectionRef?: Ref<HTMLDivElement>;
    headingRef?: Ref<HTMLHeadingElement>;
    /** The inputs, rendered only while the step is open. */
    children?: ReactNode;
}

/**
 * One step of a vertical wizard, the same in the Factory's guided forms and the DAO flow:
 * - done: a full-width row with a gold check, the step's name above the answer, and Edit;
 * - active: the open card ("Step N of M · Title", the question, the inputs, Back and the primary button);
 * - todo: a dashed, quiet row with its number.
 * Every state renders the same section element, so React keeps its DOM node when a step opens or closes.
 */
export const WizardStep = ({
    number, total, title, question, state, summary, onEdit, onBack, action, testId, folded, direction, className, sectionRef, headingRef, children,
}: WizardStepProps) => {
    const titleId = useId();

    if (state === 'done') {
        return (
            <Box
                as="section"
                ref={sectionRef}
                aria-labelledby={titleId}
                data-testid={testId}
                data-state="done"
                data-folded={folded ? 'true' : undefined}
                display={folded ? {base: 'none', md: 'flex'} : 'flex'}
                alignItems="center"
                justifyContent="space-between"
                gap="12px"
                w="full"
                px={{base: '14px', md: '18px'}}
                py="12px"
                borderRadius="hg.lg"
                bg="hg.card"
                borderWidth="1px"
                borderColor="hg.hairline"
            >
                <Flex align="center" gap="12px" minW={0}>
                    <chakra.span {...DISC} aria-hidden bgImage="app" color="hg.buttonText">
                        <LuCheck size={14} strokeWidth={3}/>
                    </chakra.span>
                    <VStack align="start" gap="1px" minW={0}>
                        <chakra.span id={titleId} fontSize="12px" color="hg.text.faint">{title}</chakra.span>
                        <chakra.span fontSize="14px" fontWeight="600" color="fg" minW={0} overflowWrap="anywhere">{summary}</chakra.span>
                    </VStack>
                </Flex>
                {onEdit && (
                    <Button variant="ghost" size="sm" flex="none" color="hg.link" _hover={{bg: 'app.subtle'}} aria-label={`Edit ${title}`} onClick={onEdit}>
                        Edit
                    </Button>
                )}
            </Box>
        );
    }

    if (state === 'todo') {
        return (
            <Box
                as="section"
                ref={sectionRef}
                aria-labelledby={titleId}
                data-testid={testId}
                data-state="todo"
                data-folded={folded ? 'true' : undefined}
                display={folded ? {base: 'none', md: 'flex'} : 'flex'}
                alignItems="center"
                gap="12px"
                px={{base: '14px', md: '18px'}}
                py="14px"
                borderRadius="hg.lg"
                borderWidth="1px"
                borderStyle="dashed"
                borderColor="hg.hairline"
            >
                <chakra.span {...DISC} aria-hidden borderWidth="1px" borderColor="hg.hairline" color="hg.text.faint" fontSize="13px" fontWeight="700">
                    {number}
                </chakra.span>
                <chakra.span id={titleId} fontSize="15px" fontWeight="600" color="hg.text.faint">{title}</chakra.span>
            </Box>
        );
    }

    const showBack = Boolean(onBack) && number > 1;
    return (
        <Box
            as="section"
            ref={sectionRef}
            aria-labelledby={titleId}
            aria-current="step"
            data-testid={testId}
            data-state="active"
            data-direction={direction}
            className={className}
            borderRadius="hg.lg"
            borderWidth="1px"
            borderColor="app.solid/60"
            bg="hg.card"
            bgImage="linear-gradient(180deg, {colors.app.subtle} 0%, transparent 160px)"
            boxShadow="hg.featured"
        >
            <VStack align="stretch" gap="16px" p={{base: '16px', md: '22px'}}>
                <Flex align="center" gap="10px">
                    <chakra.span {...DISC} aria-hidden borderWidth="2px" borderColor="app.solid" color="app.fg" fontSize="13px" fontWeight="800">
                        {number}
                    </chakra.span>
                    <chakra.span fontSize="12px" fontWeight="700" letterSpacing="0.04em" textTransform="uppercase" color="app.fg">
                        {total ? `Step ${number} of ${total}` : `Step ${number}`}
                        {question !== undefined && <> · <span id={titleId}>{title}</span></>}
                    </chakra.span>
                </Flex>
                <chakra.h2
                    ref={headingRef}
                    id={question === undefined ? titleId : undefined}
                    tabIndex={-1}
                    m="0"
                    fontSize={{base: '18px', md: '20px'}}
                    fontWeight="700"
                    outline="none"
                >
                    {question ?? title}
                </chakra.h2>
                {children}
            </VStack>
            {(showBack || action) && (
                <Flex
                    justify="space-between"
                    align="center"
                    gap="12px"
                    px={{base: '16px', md: '22px'}}
                    py="12px"
                    borderTopWidth="1px"
                    borderColor="hg.divider"
                    bg="hg.card"
                    borderBottomRadius="hg.lg"
                    // Phones: the step's primary button stays at the bottom of the screen.
                    position={{base: 'sticky', md: 'static'}}
                    bottom="0"
                    zIndex={1}
                >
                    {showBack ? <WizardBackButton onClick={onBack!}/> : <span/>}
                    {action && (
                        <Button
                            variant={hgVariant('primary')}
                            size={{base: 'lg', md: 'md'}}
                            flex={{base: '1', md: 'none'}}
                            maxW={{base: '280px', md: 'none'}}
                            disabled={action.disabled}
                            loading={action.loading}
                            onClick={action.onClick}
                        >
                            {action.label}
                        </Button>
                    )}
                </Flex>
            )}
        </Box>
    );
};

/** The Back button of every wizard step. */
export const WizardBackButton = ({onClick, children = 'Back'}: {onClick: () => void; children?: ReactNode}) => (
    <Button variant="ghost" size="sm" color="hg.link" _hover={{bg: 'app.subtle'}} onClick={onClick}>
        <LuArrowUp aria-hidden/>
        {children}
    </Button>
);

/**
 * One option of a wizard step's radio group, as a card with a title and a line of text. Put the cards inside an
 * element with `role="radiogroup"` and an `aria-label`. `badge` sits right of the title ("Most DAOs"); a `disabled`
 * card can't be picked, and its `note` (a warning line under the text) says why.
 */
export const WizardChoiceCard = ({selected, title, text, onSelect, testId, badge, disabled, note}: {
    selected: boolean; title: string; text: ReactNode; onSelect: () => void; testId?: string;
    badge?: string; disabled?: boolean; note?: ReactNode;
}) => (
    <chakra.button
        type="button"
        role="radio"
        aria-checked={selected}
        disabled={disabled}
        onClick={onSelect}
        data-testid={testId}
        data-checked={selected ? '' : undefined}
        display="flex"
        alignItems="start"
        gap="12px"
        w="full"
        p="14px"
        textAlign="left"
        borderRadius="hg.md"
        borderWidth="1px"
        borderColor={selected ? 'app.solid/60' : 'hg.hairline'}
        bg={selected ? 'app.subtle' : 'hg.inset'}
        cursor={disabled ? 'not-allowed' : 'pointer'}
        opacity={disabled ? 0.6 : 1}
        focusVisibleRing="outside"
    >
        <chakra.span
            aria-hidden
            mt="2px"
            boxSize="18px"
            flexShrink={0}
            display="inline-flex"
            alignItems="center"
            justifyContent="center"
            borderRadius="full"
            borderWidth="2px"
            borderColor={selected ? 'app.solid' : 'hg.hairline'}
        >
            {selected && <chakra.span boxSize="8px" borderRadius="full" bg="app.solid"/>}
        </chakra.span>
        <VStack as="span" align="stretch" gap="2px" minW={0} flex="1">
            <Flex as="span" justify="space-between" gap="12px" wrap="wrap">
                <chakra.span fontSize="15px" fontWeight="700">{title}</chakra.span>
                {badge && <chakra.span fontSize="13px" color="fg.muted">{badge}</chakra.span>}
            </Flex>
            <chakra.span fontSize="14px" lineHeight="1.5" color="fg.muted">{text}</chakra.span>
            {note && <chakra.span fontSize="12px" lineHeight="1.5" color="hg.warning">{note}</chakra.span>}
        </VStack>
    </chakra.button>
);

export type DaoVoterKind = 'stakers' | 'members';

/**
 * "Who votes in your DAO?": the first choice of every DAO wizard (the Factory's and the SubDAO dialog's). Stakers
 * first, then a member list; nothing is picked until `value` says so.
 */
export const DaoVotersChoice = ({value, onChange}: {value?: DaoVoterKind; onChange: (value: DaoVoterKind) => void}) => (
    <>
        <Grid role="radiogroup" aria-label="Who votes" templateColumns={{base: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))'}} gap="12px">
            <WizardChoiceCard
                testId="type-stake"
                selected={value === 'stakers'}
                title="Stakers"
                text="Everyone who stakes in the rewards you pick. Voting power = stake."
                onSelect={() => onChange('stakers')}
            />
            <WizardChoiceCard
                testId="type-static"
                selected={value === 'members'}
                title="A member list"
                text="A fixed list of addresses, one vote each. For a team or a council."
                onSelect={() => onChange('members')}
            />
        </Grid>
        <chakra.span fontSize="12px" color="hg.text.faint">This can't change later.</chakra.span>
    </>
);
