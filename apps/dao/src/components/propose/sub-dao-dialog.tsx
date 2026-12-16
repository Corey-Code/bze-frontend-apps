'use client';

import {useCallback, useMemo, useState} from 'react';
import {Button, chakra, CloseButton, Dialog, Flex, Portal} from '@chakra-ui/react';
import {CreateDaoFlow, hgVariant, type CreateDaoDraft, type CreateDaoServices, type DaoCoin} from '@bze/bze-ui-kit';
import {draftFromField, subDaoFields, type CreateSubDaoFields} from '@/lib/actions/create-sub-dao';
import type {ActionContext, ActionFields} from '@/lib/actions/types';

interface Props {
    ctx: ActionContext;
    /** The fields of the action being edited; empty for a new one. */
    fields: ActionFields;
    /** What the rest of the list already takes from the treasury, per token (base units). */
    otherSpend: DaoCoin[];
    /** The last button of the wizard ("Add to proposal", "Add to the list"). */
    addLabel: string;
    onAdd: (fields: CreateSubDaoFields) => void;
    onClose: () => void;
}

/**
 * "Create a SubDAO" (boards F5, I9): the Factory's creation wizard in its SubDAO mode, in a dialog over the composer
 * (a full-screen sheet on a phone). Nothing is signed: its last button adds the action. Closing it with changes asks
 * first, so a half-filled SubDAO is never lost by a stray click.
 */
export const SubDaoDialog = ({ctx, fields, otherSpend, addLabel, onAdd, onClose}: Props) => {
    const saved = useMemo(() => draftFromField(fields.draft), [fields.draft]);
    // the params the composer already read: the wizard does not read them again
    const services = useMemo<Partial<CreateDaoServices>>(() => ({getParams: async () => ctx.params}), [ctx.params]);
    // the first draft the wizard reports is the baseline: anything else is a change worth asking about
    const [drafts, setDrafts] = useState<{first: string; last: string} | null>(null);
    const onDraftChange = useCallback((draft: CreateDaoDraft | undefined) => {
        if (!draft) return;
        const text = JSON.stringify(draft);
        setDrafts((d) => (d ? {...d, last: text} : {first: text, last: text}));
    }, []);
    const changed = drafts !== null && drafts.first !== drafts.last;
    const [confirming, setConfirming] = useState(false);
    const requestClose = () => (changed ? setConfirming(true) : onClose());

    return (
        <Dialog.Root
            open
            onOpenChange={(e) => { if (!e.open) requestClose(); }}
            placement="center"
            scrollBehavior="inside"
            closeOnInteractOutside={false}
        >
            <Portal>
                <Dialog.Backdrop />
                <Dialog.Positioner p={{base: 0, md: undefined}}>
                    <Dialog.Content
                        w={{base: '100vw', md: '760px'}} maxW="100vw" h={{base: '100dvh', md: 'auto'}} maxH={{base: '100dvh', md: '90vh'}}
                        m={{base: 0, md: undefined}} borderRadius={{base: 0, md: '20px'}} bg="hg.card" borderWidth={{base: 0, md: '1px'}} borderColor="hg.hairline"
                        data-testid="sub-dao-dialog"
                    >
                        <Dialog.Header px={{base: '16px', md: '24px'}} pt={{base: '14px', md: '24px'}} pb="10px" pe="64px" flexDirection="column" alignItems="flex-start" gap="2px" borderBottomWidth={{base: '1px', md: 0}} borderColor="hg.hairline">
                            <Dialog.Title fontSize={{base: '17px', md: '19px'}} fontWeight="700">Create a SubDAO</Dialog.Title>
                            <chakra.span fontSize="13px" color="fg.muted" data-testid="sub-dao-dialog-subtitle">
                                {ctx.runsNow ? 'Added to the list. Created when you run it.' : 'Added to this proposal. Created when it passes.'}
                            </chakra.span>
                        </Dialog.Header>
                        <Dialog.Body px={{base: '16px', md: '24px'}} pt="14px" pb="24px">
                            <CreateDaoFlow
                                subDao={{
                                    parent: {name: ctx.dao.name, address: ctx.dao.address},
                                    treasury: ctx.treasury,
                                    otherSpend,
                                    runsNow: ctx.runsNow,
                                    startAt: saved ? 'review' : undefined,
                                    addLabel,
                                    onAdd: (added) => onAdd(subDaoFields(added)),
                                }}
                                draft={saved}
                                onDraftChange={onDraftChange}
                                services={services}
                            />
                        </Dialog.Body>
                        <Dialog.CloseTrigger asChild top={{base: '8px', md: '18px'}} insetEnd={{base: '8px', md: '18px'}}>
                            <CloseButton boxSize="44px" aria-label="Close" data-testid="sub-dao-dialog-close" />
                        </Dialog.CloseTrigger>
                        {confirming && (
                            <Flex
                                position="absolute" inset="0" bg="blackAlpha.700" align="center" justify="center" p="16px" borderRadius="inherit" zIndex="1"
                                role="alertdialog" aria-modal="true" aria-label="Discard this SubDAO?" data-testid="sub-dao-discard"
                            >
                                <Flex direction="column" gap="16px" p="22px" maxW="380px" w="100%" bg="hg.card" borderRadius="16px" borderWidth="1px" borderColor="hg.hairline">
                                    <chakra.strong fontSize="17px">Discard this SubDAO?</chakra.strong>
                                    <chakra.span fontSize="14px" color="fg.muted">What you filled in is lost. The rest of the proposal stays as it is.</chakra.span>
                                    <Flex gap="8px" justify="flex-end" wrap="wrap">
                                        <Button variant="ghost" color="hg.link" onClick={() => setConfirming(false)} data-testid="sub-dao-keep">Keep editing</Button>
                                        <Button variant={hgVariant('danger')} onClick={onClose} data-testid="sub-dao-discard-confirm">Discard</Button>
                                    </Flex>
                                </Flex>
                            </Flex>
                        )}
                    </Dialog.Content>
                </Dialog.Positioner>
            </Portal>
        </Dialog.Root>
    );
};
