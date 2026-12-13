'use client';

import {useRef, useState} from 'react';
import {Button, chakra, Flex} from '@chakra-ui/react';
import {LuDownload} from 'react-icons/lu';
import {InfoTip} from '../info-tip';
import {MEMBER_CSV_EXAMPLE, memberCsvWarning, readMemberCsv} from '../../utils/dao/create';

/** A file the user picked: only its text is read. */
export interface MemberCsvFile {
    text: () => Promise<string>;
}

export interface MemberCsvImportProps {
    /** The addresses already listed: the file's copies of them are skipped. */
    listed: string[];
    /** Gets the valid addresses of the file's first column, in order. */
    onImport: (addresses: string[]) => void;
}

/**
 * Import CSV for a member list (DAO creation and "Change the members"): a button that opens the file picker, a tip
 * with the format, an example file with placeholders, and a warning naming the lines that were left out. Only the
 * first column of the file is read; a first line that is no address is taken for a header and skipped quietly.
 */
export const MemberCsvImport = ({listed, onImport}: MemberCsvImportProps) => {
    const input = useRef<HTMLInputElement>(null);
    const [warning, setWarning] = useState<string>();

    const read = async (file: MemberCsvFile | undefined) => {
        if (!file) return;
        const result = readMemberCsv(await file.text(), listed);
        setWarning(memberCsvWarning(result));
        if (result.addresses.length > 0) onImport(result.addresses);
    };

    return (
        <Flex direction="column" gap="6px" data-testid="member-csv-import">
            <Flex align="center" gap="10px" wrap="wrap">
                <Button variant="outline" size="sm" minH="44px" onClick={() => input.current?.click()} data-testid="import-csv">Import CSV</Button>
                <InfoTip label="About the CSV format" align="start" testId="import-csv-tip">
                    One address per line in the first column. Other columns are ignored, and a first line with column names is fine.
                </InfoTip>
                <chakra.a
                    href={`data:text/csv;charset=utf-8,${encodeURIComponent(MEMBER_CSV_EXAMPLE)}`}
                    download="members-example.csv"
                    display="inline-flex"
                    alignItems="center"
                    gap="6px"
                    fontSize="14px"
                    fontWeight="600"
                    color="hg.link"
                    data-testid="import-csv-example"
                >
                    <LuDownload aria-hidden/> Example file
                </chakra.a>
                <chakra.input
                    ref={input}
                    type="file"
                    display="none"
                    accept=".csv,.txt,text/csv,text/plain"
                    aria-label="CSV file"
                    data-testid="import-csv-file"
                    onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        await read(file);
                    }}
                />
            </Flex>
            {warning && <chakra.span fontSize="12px" color="hg.warning" aria-live="polite" data-testid="import-csv-warning">{warning}</chakra.span>}
        </Flex>
    );
};
