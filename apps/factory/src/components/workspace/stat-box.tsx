"use client"

import React from 'react'
import { Box, type BoxProps, Text } from '@chakra-ui/react'
import { HgCard } from '@bze/bze-ui-kit'

export function StatBox({ label, value, hint, minW = '40', gridColumn }: {
    label: string;
    value: React.ReactNode;
    hint?: React.ReactNode;
    minW?: string;
    /** Its place in a parent grid (e.g. a full row on phones). */
    gridColumn?: BoxProps['gridColumn'];
}) {
    return (
        <HgCard px="20px" py="18px" flex="1" minW={minW} gridColumn={gridColumn} display="flex" flexDirection="column" gap="6px">
            <Text fontSize="13px" color="fg.muted">
                {label}
            </Text>
            <Box fontSize="18px" fontWeight="700" color="fg" wordBreak="break-word">
                {value}
            </Box>
            {hint && (
                <Text fontSize="12px" color="hg.text.faint">
                    {hint}
                </Text>
            )}
        </HgCard>
    )
}
