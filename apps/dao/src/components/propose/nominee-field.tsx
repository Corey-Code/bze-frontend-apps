'use client';

import {createContext, useContext, useEffect, useRef, useState, type ReactNode} from 'react';
import {chakra, CloseButton, Flex, Input, type InputProps} from '@chakra-ui/react';
import {LuSearch} from 'react-icons/lu';
import {useAsync} from '@/hooks/useAsync';
import {looksLikeAddress, MIN_SEARCH, nomineeDaoLine, type DaoSearchClient} from '@/lib/dao-search';
import {truncateAddress} from '@bze/bze-ui-kit';

/** The DAO search of the nominee fields; null (the default) leaves them paste only. Pages provide the live one. */
const DaoSearchContext = createContext<DaoSearchClient | null>(null);

export const DaoSearchProvider = ({value, children}: {value: DaoSearchClient | null; children: ReactNode}) => (
    <DaoSearchContext.Provider value={value}>{children}</DaoSearchContext.Provider>
);

const SEARCH_DELAY_MS = 300;

interface Props {
    /** The nominee's address (what the form keeps): never the typed name. */
    value: string;
    onChange: (address: string) => void;
    /** The input's look, the form's own. */
    inputStyle?: InputProps;
    placeholder?: string;
    testId?: string;
    /** Addresses never looked up (the DAO itself, its admin): the nominee check refuses them, and the field keeps them as typed. */
    noLookup?: readonly string[];
}

/**
 * The nominee field (F7, row 45): typing a name lists DAOs from BZE Scan's name search (name, "Governed by …", short
 * address); picking one, or pasting the address of one, shows its name and address with a clear button and the line
 * that its voters have to accept. Pasting any bze1… address still works, and with Scan down (or a Scan without the
 * search) the field is paste only. The form keeps only the address, so a draft or an edit shows the same thing.
 */
export const NomineeField = ({value, onChange, inputStyle, placeholder = 'Search a DAO by name, or paste bze1…', testId = 'nominee', noLookup = []}: Props) => {
    const search = useContext(DaoSearchContext);
    const [typed, setTyped] = useState(value);
    const [term, setTerm] = useState('');
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    // a search still waiting for its delay never runs once the field is gone
    useEffect(() => () => {
        if (timer.current) clearTimeout(timer.current);
    }, []);

    const address = value.trim();
    const skipped = (a: string) => noLookup.some((x) => x.toLowerCase() === a.toLowerCase());
    const lookup = !!search && /^bze1/i.test(address) && !skipped(address);
    const picked = useAsync(lookup ? `dao:${address}` : null, () => search!.byAddress(address));
    const query = term.trim();
    const results = useAsync(search && query.length >= MIN_SEARCH ? `q:${query}` : null, () => search!.search(query));

    const type = (text: string) => {
        setTyped(text);
        if (timer.current) clearTimeout(timer.current);
        if (text.trim() === '' || looksLikeAddress(text)) {
            // an address (pasted or typed) is the nominee as it is
            setTerm('');
            onChange(text);
            return;
        }
        // a name: the form has no nominee until a DAO is picked
        onChange('');
        timer.current = setTimeout(() => setTerm(text), SEARCH_DELAY_MS);
    };
    const pick = (next: string) => {
        setTyped(next);
        setTerm('');
        onChange(next);
    };
    const clear = () => {
        setTyped('');
        setTerm('');
        onChange('');
    };

    const dao = picked.data && address !== '' ? picked.data : null;
    if (dao) {
        return (
            <Flex direction="column" gap="8px" w="100%" data-testid="nominee-picked">
                <Flex align="center" gap="12px" px="14px" py="10px" borderRadius="12px" borderWidth="1px" borderColor="app.border" bg="hg.inset" minW="0">
                    <Flex direction="column" gap="2px" minW="0" flex="1">
                        <chakra.strong fontSize="15px" overflowWrap="anywhere" data-testid="nominee-picked-name">{dao.name}</chakra.strong>
                        <chakra.span fontFamily="mono" fontSize="13px" color="hg.text.secondary" title={dao.address}>{truncateAddress(dao.address)}</chakra.span>
                    </Flex>
                    <CloseButton size="sm" aria-label="Clear the nominee" onClick={clear} data-testid="nominee-clear" />
                </Flex>
                <chakra.span fontSize="13px" lineHeight="1.5" color="hg.text.secondary" data-testid="nominee-dao-line">{nomineeDaoLine(dao.name)}</chakra.span>
            </Flex>
        );
    }

    const answer = query.length >= MIN_SEARCH && !looksLikeAddress(typed) ? results.data : undefined;
    return (
        <Flex direction="column" gap="8px" w="100%" minW="0">
            <chakra.div position="relative" w="100%">
                {search && <chakra.span position="absolute" insetStart="14px" top="50%" transform="translateY(-50%)" color="hg.text.faint" display="inline-flex" aria-hidden zIndex="1"><LuSearch size={16} /></chakra.span>}
                <Input
                    {...inputStyle}
                    ps={search ? '40px' : undefined}
                    placeholder={search ? placeholder : 'bze1…'}
                    autoCapitalize="none"
                    spellCheck={false}
                    value={typed}
                    onChange={(e) => type(e.target.value)}
                    data-testid={testId}
                />
            </chakra.div>
            {answer?.state === 'ok' && answer.items.some((d) => !skipped(d.address)) && (
                <chakra.ul m="0" p="4px" listStyleType="none" borderRadius="12px" borderWidth="1px" borderColor="hg.hairline" bg="hg.card" display="flex" flexDirection="column" gap="2px" data-testid="nominee-results">
                    {answer.items.filter((d) => !skipped(d.address)).map((d) => (
                        <li key={d.id}>
                            <chakra.button
                                type="button" w="100%" display="flex" gap="12px" alignItems="center" justifyContent="space-between" textAlign="start" px="10px" py="8px" borderRadius="10px"
                                bg="transparent" cursor="pointer" _hover={{bg: 'hg.hoverFill'}} onClick={() => pick(d.address)} data-testid={`nominee-result-${d.id}`}
                            >
                                <Flex direction="column" gap="2px" minW="0">
                                    <chakra.strong fontSize="14px" overflowWrap="anywhere">{d.name}</chakra.strong>
                                    <chakra.span fontSize="12px" color="hg.text.faint">{d.governed}</chakra.span>
                                </Flex>
                                <chakra.span fontFamily="mono" fontSize="12px" color="hg.text.secondary" flex="none" title={d.address}>{truncateAddress(d.address)}</chakra.span>
                            </chakra.button>
                        </li>
                    ))}
                </chakra.ul>
            )}
            {answer?.state === 'ok' && !answer.items.some((d) => !skipped(d.address)) && <chakra.span fontSize="12px" color="hg.text.faint" data-testid="nominee-no-results">No DAO by that name. You can paste an address instead.</chakra.span>}
            {answer?.state === 'unavailable' && <chakra.span fontSize="12px" color="hg.text.faint" data-testid="nominee-search-down">Searching by name needs BZE Scan, which is not answering. Paste the address instead.</chakra.span>}
        </Flex>
    );
};
