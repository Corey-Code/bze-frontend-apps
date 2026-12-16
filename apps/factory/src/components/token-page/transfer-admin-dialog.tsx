"use client"

import React, { useEffect, useState } from 'react'
import NextLink from 'next/link'
import { Box, Button, chakra, Field, HStack, Text, VStack } from '@chakra-ui/react'
import { bze } from '@bze/bzejs'
import { LuPencil, LuTriangleAlert } from 'react-icons/lu'
import { Asset, type DaoNameSearch, getChainName, hgVariant, networkFeeText, prettyAmount, truncateAddress, useGasFeeEstimate, useReviewGasFee, useToast } from '@bze/bze-ui-kit'
import { useChain } from '@interchain-kit/react'
import { FactoryDialog } from '@/components/ui/factory-dialog'
import { TxPanel } from '@/components/guided/tx-panel'
import { WarningNote } from '@/components/guided/notes'
import { useWizardTx } from '@/hooks/useWizardTx'
import { adminTxHref, transferAdminError } from '@/lib/permissions'
import { daoAddressHint, daoHandoverNote, daoLabel } from '@/lib/dao-admin'
import { tokenDaoHref } from '@/lib/token-dao'
import { tokenPageReturn } from '@/lib/workspace'
import { withReturn } from '@/components/guided/return-to'
import { useDaoAdmin, useDaoModuleSupported } from '@/hooks/useDaoAdmin'
import { DaoAdminSummary } from '@/components/dao-admin/dao-admin-summary'
import { AdminAddressField } from '@/components/dao-admin/admin-address-field'

const { changeAdmin } = bze.tokenfactory.MessageComposer.withTypeUrl

/** One review row: a label on the left, what it means on the right; amber when it needs care. */
function ReviewRow({ label, value, warn = false }: { label: string; value: string; warn?: boolean }) {
    return (
        <HStack
            justify="space-between"
            align="start"
            gap="12px"
            flexWrap="wrap"
            px="14px"
            py="10px"
            borderRadius="12px"
            bg={warn ? 'hg.warning/8' : 'hg.inset'}
            borderWidth="1px"
            borderColor={warn ? 'hg.warning/40' : 'hg.divider'}
            data-testid="transfer-review-row"
        >
            <Text fontSize="13px" fontWeight="700" color={warn ? 'hg.warning.text' : 'fg.muted'}>{label}</Text>
            <Text fontSize="14px" textAlign="end" flex="1 1 200px" color={warn ? 'hg.warning.text' : 'fg'}>{value}</Text>
        </HStack>
    )
}

/** "Step N of 2 · Title", as the wizards number their steps. */
function StepLabel({ number, title }: { number: number; title: string }) {
    return (
        <chakra.span fontSize="11px" letterSpacing="0.1em" textTransform="uppercase" fontWeight="700" color="hg.text.faint">
            {`Step ${number} of 2 · ${title}`}
        </chakra.span>
    )
}

interface TransferAdminDialogProps {
    asset: Asset;
    open: boolean;
    onClose: () => void;
    /** After the chain confirmed it: reload the admin, so the section shows the new one. */
    onTransferred: () => void;
    /** An address to start with (the create-a-DAO flow opens the dialog with the new DAO's address). */
    initialAddress?: string;
    /** The admin field's DAO name search; the Factory's by default. */
    daoSearch?: DaoNameSearch;
}

/** The dialog's body: mounted only while open, so the address starts empty every time. */
function TransferAdminContent({ asset, open, onClose, onTransferred, initialAddress = '', daoSearch }: TransferAdminDialogProps) {
    const ticker = asset.ticker
    const { address } = useChain(getChainName())
    const { toast } = useToast()
    const tableFee = useGasFeeEstimate('change-admin')

    const [recipient, setRecipient] = useState(initialAddress)
    const [touched, setTouched] = useState(false)
    const [step, setStep] = useState<'address' | 'review'>('address')

    const newAdmin = recipient.trim()
    const error = transferAdminError(recipient, address)
    // The lookup only informs: it never blocks the transfer, and a failed one reads as a plain address.
    const daoSupported = useDaoModuleSupported()
    const { dao, lookup, isLoading: isCheckingDao } = useDaoAdmin(error === '' ? newAdmin : undefined)
    // A DAO with an admin above it: the handover note names that admin.
    const { dao: adminDao, isLoading: isCheckingAdmin } = useDaoAdmin(dao && dao.admin !== dao.address ? dao.admin : undefined)
    // Continue and Transfer wait for the lookup of this exact address (and of the admin above a DAO), so
    // the DAO warning can't be skipped and the handover note names that admin from the start. Both
    // lookups always settle (a failed one reads as no DAO).
    const checking = error === '' && (isCheckingDao || isCheckingAdmin)

    const buildMsgs = () => {
        if (!address || error) return undefined
        return [changeAdmin({ creator: address, denom: asset.denom, newAdmin })]
    }
    const onDone = () => {
        onTransferred()
        onClose()
        toast.success(`${ticker} admin transferred`)
    }
    const { submit, panelProps, simulateFee } = useWizardTx(buildMsgs, {
        title: `Transfer admin of ${ticker}`,
        onDone,
        onEdit: () => setStep('review'),
        href: adminTxHref(asset.denom, 'transfer'),
    })

    // The real fee, simulated once the review is showing; the table estimate until then.
    const gasFee = useReviewGasFee({ estimate: tableFee, messages: step === 'review' ? buildMsgs() : undefined, simulateFee })

    // Confirmed: nothing more to read here, the section shows the new admin.
    const confirmed = panelProps?.status === 'confirmed'
    const finish = panelProps?.onContinue
    useEffect(() => {
        if (confirmed) finish?.()
    }, [confirmed, finish])

    const toReview = () => {
        setTouched(true)
        if (!error && !checking) setStep('review')
    }

    let body: React.ReactNode
    if (panelProps) {
        body = <TxPanel {...panelProps} />
    } else if (step === 'address') {
        body = (
            <VStack as="form" align="stretch" gap="14px" aria-label="New admin address" onSubmit={(e: React.FormEvent) => { e.preventDefault(); toReview() }}>
                <StepLabel number={1} title="New admin address" />
                <Field.Root invalid={touched && error !== ''}>
                    <Field.Label fontSize="14px" fontWeight="600">New admin address</Field.Label>
                    <AdminAddressField
                        value={recipient}
                        onChange={setRecipient}
                        onBlur={() => setTouched(true)}
                        search={daoSearch}
                    />
                    <Field.ErrorText>{error}</Field.ErrorText>
                    {dao ? (
                        <Box mt="8px" w="full"><DaoAdminSummary dao={dao} showController /></Box>
                    ) : checking ? (
                        <Field.HelperText data-testid="dao-checking">Checking address…</Field.HelperText>
                    ) : lookup?.status === 'failed' ? (
                        <Field.HelperText data-testid="dao-check-failed">Couldn&apos;t check whether this is a DAO.</Field.HelperText>
                    ) : daoSupported && (
                        <Field.HelperText data-testid="dao-address-hint">
                            {daoAddressHint(ticker)}{' '}
                            <chakra.a asChild color="hg.link" fontWeight="600">
                                <NextLink href={withReturn(tokenDaoHref(asset.denom), tokenPageReturn(asset))} onClick={onClose} data-testid="create-dao-link">{`Create a DAO for ${ticker}`}</NextLink>
                            </chakra.a>
                        </Field.HelperText>
                    )}
                </Field.Root>
                <Box>
                    <Button type="submit" variant={hgVariant('primary')} size="md" disabled={(touched && error !== '') || checking}>
                        Continue
                    </Button>
                </Box>
            </VStack>
        )
    } else {
        body = (
            <VStack align="stretch" gap="14px" as="section" aria-label="Review">
                <HStack justify="space-between" gap="10px" flexWrap="wrap" px="14px" py="10px" borderRadius="12px" borderWidth="1px" borderColor="hg.divider">
                    <Text fontSize="13px" minW={0} overflowWrap="anywhere">
                        <Text as="span" color="fg.muted">New admin </Text>
                        <Text as="span" fontFamily={dao ? undefined : 'mono'} title={newAdmin} data-testid="transfer-new-admin">{dao ? daoLabel(dao) : truncateAddress(newAdmin)}</Text>
                    </Text>
                    <Button variant="ghost" size="xs" color="hg.link" onClick={() => setStep('address')}>
                        <LuPencil /> Edit
                    </Button>
                </HStack>
                <StepLabel number={2} title="Review" />
                <VStack align="stretch" gap="8px">
                    <ReviewRow label="They get" value="Admin" />
                    <ReviewRow label="You lose" value="Admin" warn />
                </VStack>
                {dao && (
                    <>
                        <DaoAdminSummary dao={dao} showController />
                        <Text fontSize="13px" data-testid="dao-handover-note">{daoHandoverNote(ticker, dao, adminDao)}</Text>
                    </>
                )}
                <WarningNote>Triple-check the address.</WarningNote>
                {gasFee.amount.gt(0) && (
                    <Text fontSize="13px" color="fg.muted">{`Network fee: ${networkFeeText({ amount: prettyAmount(gasFee.displayAmount), ticker: gasFee.ticker, simulated: gasFee.isSimulated })}`}</Text>
                )}
            </VStack>
        )
    }

    return (
        <FactoryDialog
            open={open}
            onClose={onClose}
            width="520px"
            sheetOnPhones
            title={`Transfer admin of ${ticker}`}
            footer={!panelProps && step === 'review' ? (
                <>
                    <Button variant={hgVariant('secondary')} size="lg" onClick={() => setStep('address')} flex={{ base: '1 1 100%', md: '0 0 auto' }}>
                        Back
                    </Button>
                    <Button
                        variant="outline"
                        size="lg"
                        fontWeight="700"
                        color="hg.warning.text"
                        borderColor="hg.warning/40"
                        bg="transparent"
                        _hover={{ bg: 'hg.warning/8' }}
                        onClick={() => submit()}
                        disabled={!address || error !== '' || checking}
                        flex={{ base: '1 1 100%', md: '0 0 auto' }}
                    >
                        <LuTriangleAlert /> Transfer admin
                    </Button>
                </>
            ) : undefined}
        >
            {body}
        </FactoryDialog>
    )
}

/**
 * "Transfer admin": a two-step wizard in a dialog (new admin address → Review), then the TxPanel.
 * One MsgChangeAdmin to the new address; the wallet loses every admin power at once.
 */
export function TransferAdminDialog(props: TransferAdminDialogProps) {
    return props.open ? <TransferAdminContent {...props} /> : null
}
