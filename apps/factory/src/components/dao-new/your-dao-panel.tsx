"use client"

import React from 'react'
import { Box, chakra, Flex, Text, VStack } from '@chakra-ui/react'
import { HgCard, type CreateDaoPanel } from '@bze/bze-ui-kit'
import { PayPanel, type PayRow } from '@/components/guided/pay-panel'

export interface YourDaoRow {
    label: string;
    value: React.ReactNode;
}

/**
 * The "Your DAO" panel beside the wizard on a wide screen (under the steps on a phone): the answers so
 * far, then what the wallet pays (the same "You will pay" panel as every other Factory form, fed with
 * the creation fee the flow reports).
 */
export function YourDaoPanel({ leading, panel }: { leading: YourDaoRow[]; panel?: CreateDaoPanel }) {
    const rows: YourDaoRow[] = [...leading, ...(panel?.rows ?? [])]
    const feeCoin = panel?.pay?.feeCoin
    const payRows: PayRow[] = [feeCoin ? { label: 'Creation fee', coin: feeCoin } : { label: 'Creation fee', text: 'No creation fee' }]
    return (
        <VStack align="stretch" gap="12px">
            <HgCard p="18px" data-testid="your-dao-panel">
                <VStack align="stretch" gap="12px">
                    <chakra.h2 m="0" fontSize="12px" fontWeight="700" letterSpacing="0.08em" textTransform="uppercase" color="hg.text.faint">Your DAO</chakra.h2>
                    {rows.length === 0 && <Text fontSize="14px" color="fg.muted">Your answers appear here as you go.</Text>}
                    {rows.map(r => (
                        <Flex key={r.label} direction="column" gap="2px" data-testid="your-dao-row">
                            <chakra.span fontSize="12px" color="hg.text.faint">{r.label}</chakra.span>
                            <chakra.span fontSize="14px" fontWeight="600" overflowWrap="anywhere">{r.value}</chakra.span>
                        </Flex>
                    ))}
                </VStack>
            </HgCard>
            {panel?.pay && (
                <Box data-testid="your-dao-pay">
                    <PayPanel rows={payRows} moduleFee={feeCoin} txKind="create-dao" />
                </Box>
            )}
        </VStack>
    )
}
