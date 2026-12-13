"use client"

import React from 'react'
import { Box } from '@chakra-ui/react'
import { DaoNameField, type DaoNameSearch } from '@bze/bze-ui-kit'
import { adminDaoSearch } from '@/lib/admin-dao-search'

/**
 * A token's new admin: any address can be pasted, and a DAO can be found by name. The value is
 * always the address. The host shows what the picked DAO is (DaoAdminSummary), so the field's own
 * line under it is left out.
 */
export function AdminAddressField({ value, onChange, onBlur, search = adminDaoSearch }: {
    value: string;
    onChange: (address: string) => void;
    onBlur?: () => void;
    search?: DaoNameSearch;
}) {
    return (
        <Box w="full" onBlur={onBlur}>
            <DaoNameField value={value} onChange={onChange} search={search} pickedNote={null} />
        </Box>
    )
}
