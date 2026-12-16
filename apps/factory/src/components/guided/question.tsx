"use client"

import React, { useEffect, useRef, useState } from 'react'
import { Global, css } from '@emotion/react'
import { WizardStep } from '@bze/bze-ui-kit'
import type { StepDirection, StepState } from './use-guided-steps'
import { usePrefersReducedMotion } from './use-reduced-motion'
import { useGuidedFormLocked } from './guided-form'

export interface StepAction {
    label: React.ReactNode;
    onClick: () => void;
    disabled?: boolean;
    loading?: boolean;
}

interface QuestionProps {
    number: number;
    /** How many steps the wizard has: the eyebrow reads "Step N of M". */
    total?: number;
    /** The step's name: the eyebrow of the open card and the label of its done row. */
    title: string;
    /** The question the open card asks (its heading). Default: the title. */
    question?: React.ReactNode;
    state: StepState;
    /** Which way the wizard moved to this step (useGuidedSteps): sets the slide. */
    direction?: StepDirection;
    /** The answer as a sentence, shown once the step is done. */
    summary?: React.ReactNode;
    /** Reopens a done step (the Edit button). */
    onEdit?: () => void;
    /** "↑ Back" in the open card's footer; never shown on step 1. */
    onBack?: () => void;
    /** The open card's primary button ("Continue", "Review <thing>"). */
    action?: StepAction;
    /** The inputs, rendered only while the step is open. */
    children?: React.ReactNode;
}

/** The class that starts the slide-in of an open step card (none under reduced motion). */
export const STEP_ENTER_CLASS: Record<StepDirection, string> = {
    forward: 'wizard-step-enter-forward',
    back: 'wizard-step-enter-back',
}

// Forward: the new step comes up from 32 px below; back or edit: down from 32 px above.
const slideStyles = css`
    @keyframes wizard-step-from-below { from { opacity: 0; transform: translateY(32px); } to { opacity: 1; transform: none; } }
    @keyframes wizard-step-from-above { from { opacity: 0; transform: translateY(-32px); } to { opacity: 1; transform: none; } }
    .${STEP_ENTER_CLASS.forward} { animation: wizard-step-from-below 0.34s cubic-bezier(.2,.8,.2,1) both; }
    .${STEP_ENTER_CLASS.back} { animation: wizard-step-from-above 0.34s cubic-bezier(.2,.8,.2,1) both; }
    @media (prefers-reduced-motion: reduce) {
        .${STEP_ENTER_CLASS.forward}, .${STEP_ENTER_CLASS.back} { animation: none; }
    }
`

/**
 * One step of a vertical wizard:
 * - done: a full-width row with a check badge, the step's name above the answer, and Edit;
 * - active: the one open card ("Step N of M · Title", the question, the inputs, Back and the
 *   primary button), sliding in from below going forward and from above going back;
 * - todo: a dashed, quiet row that can't be clicked.
 *
 * When a step opens (not on the first render), it is scrolled into view and its heading takes
 * the focus. The step never changes on scroll. Every state renders the same <Box as="section">,
 * so React keeps the section's DOM node (and anything holding it) when a step opens or closes.
 */
export function Question({ number, total, title, question, state, direction = 'forward', summary, onEdit, onBack, action, children }: QuestionProps) {
    const sectionRef = useRef<HTMLDivElement>(null)
    const headingRef = useRef<HTMLHeadingElement>(null)
    const reducedMotion = usePrefersReducedMotion()
    // A transaction panel is up: the answers can't change any more.
    const locked = useGuidedFormLocked()

    // Whether this step has opened since the page loaded: the first open step of a fresh page
    // doesn't slide, scroll or steal the focus.
    const [seen, setSeen] = useState(state)
    const [opened, setOpened] = useState(false)
    if (seen !== state) {
        setSeen(state)
        if (state === 'active') setOpened(true)
    }

    const wasActive = useRef(state === 'active')
    useEffect(() => {
        const opening = state === 'active' && !wasActive.current
        wasActive.current = state === 'active'
        if (!opening) return
        sectionRef.current?.scrollIntoView?.({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' })
        headingRef.current?.focus({ preventScroll: true })
    }, [state, reducedMotion])

    const enterClass = state === 'active' && opened && !reducedMotion ? STEP_ENTER_CLASS[direction] : undefined

    return (
        <WizardStep
            number={number}
            total={total}
            title={title}
            question={question}
            state={state}
            direction={direction}
            summary={summary}
            onEdit={locked ? undefined : onEdit}
            onBack={onBack}
            action={action}
            className={enterClass}
            sectionRef={sectionRef}
            headingRef={headingRef}
        >
            <Global styles={slideStyles} />
            {children}
        </WizardStep>
    )
}
