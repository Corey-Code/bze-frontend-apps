"use client"

import React, { useState } from 'react'
import { HStack, Text } from '@chakra-ui/react'
import { LuCircleCheck } from 'react-icons/lu'
import { withReturn } from '@/components/guided/return-to'
import { BrandKitCard, type BrandKitAccess } from '@/components/manage/brand-kit-card'
import { MetadataCard } from '@/components/manage/metadata-card'
import { useFactoryContext } from '@/hooks/useFactoryContext'
import { useRegistryListing } from '@/hooks/useRegistryListing'
import { useTokenMetadata } from '@/hooks/useTokenMetadata'
import { brandKitHref } from '@/lib/brand-kit'
import { officialHref } from '@/lib/registry-entry'
import type { AdminState } from '@/lib/workspace'
import { ActionGroup, ActionItem, ItemButton, ItemLink, type GroupProps } from './action-group'

/**
 * Name and description in wallets: the MetadataCard. The admin's "Edit" opens it on the form;
 * everyone else gets "View" and reads it.
 */
function MetadataItem({ asset, access }: Pick<GroupProps, 'asset' | 'access'>) {
    const [isOpen, setIsOpen] = useState(false)
    const { metadata, isLoading, refresh } = useTokenMetadata(asset.denom)
    const { refreshAssetsAfterTx } = useFactoryContext()
    const onSaved = () => {
        void refresh()
        void refreshAssetsAfterTx(asset.denom)
    }
    // While the admin query runs or failed, the card stays read-only.
    const cardAccess: AdminState = access === 'checking' ? 'unknown' : access
    const isAdmin = access === 'admin'

    return (
        <ActionItem
            testId="metadata-item"
            title="Name and description"
            line={access === 'renounced' ? 'Frozen' : undefined}
            action={
                <ItemButton onClick={() => setIsOpen(open => !open)} aria-expanded={isOpen}>
                    {isOpen ? 'Close' : isAdmin ? 'Edit' : 'View'}
                </ItemButton>
            }
        >
            {isOpen && (
                <MetadataCard
                    asset={asset}
                    metadata={metadata}
                    isLoading={isLoading}
                    access={cardAccess}
                    onSaved={onSaved}
                    startInEdit={isAdmin}
                />
            )}
        </ActionItem>
    )
}

/** The registry guide's way in (primary while not listed), or the proof the token is listed. */
function RegistryItem({ asset, back }: Pick<GroupProps, 'asset' | 'back'>) {
    const { status } = useRegistryListing(asset.denom)

    if (status === 'listed') {
        return (
            <ActionItem
                testId="registry-item"
                title="Logo in every wallet"
                line={(
                    <HStack gap="6px" color="hg.success.text" data-testid="registry-listed">
                        <LuCircleCheck size={14} />
                        <Text as="span" fontWeight="600">Listed in the registry ✓</Text>
                    </HStack>
                )}
            />
        )
    }
    return (
        <ActionItem
            testId="registry-item"
            title="Get your logo in every wallet"
            action={<ItemLink href={withReturn(officialHref(asset.denom), back)} primary>View</ItemLink>}
        />
    )
}

/**
 * Colours and a font for the Communities page: the kit drawn small, always shown; the admin edits
 * it on its own page (/brand-kit, with the way back here) and can remove it from here.
 */
function BrandKitItem({ asset, access, back }: GroupProps) {
    const cardAccess: BrandKitAccess = access === 'admin' || access === 'renounced' ? access : 'not-admin'

    return (
        <ActionItem
            testId="brand-kit-item"
            title="Brand kit"
            action={access === 'admin'
                ? <ItemLink href={withReturn(brandKitHref(asset.denom), back)}>Edit brand kit</ItemLink>
                : undefined}
        >
            <BrandKitCard asset={asset} access={cardAccess} />
        </ActionItem>
    )
}

/** Details and look: what wallets show, the registry logo, the brand kit. */
export function DetailsGroup({ asset, access, back }: GroupProps) {
    return (
        <ActionGroup id="details" title="Details and look">
            <MetadataItem asset={asset} access={access} />
            <RegistryItem asset={asset} back={back} />
            <BrandKitItem asset={asset} access={access} back={back} />
        </ActionGroup>
    )
}
