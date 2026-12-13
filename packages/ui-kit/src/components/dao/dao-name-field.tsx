'use client';

import {useEffect, useRef, useState} from 'react';
import {chakra, CloseButton, Flex} from '@chakra-ui/react';
import {TextInput} from './dao-form-parts';

/** A DAO the name field can pick: its name, how it is governed and its account. */
export interface FoundDao {
    id: string;
    name: string;
    address: string;
    /** "Governed by a member list" / "Governed by stakers". */
    governed: string;
}

/** A name search: the DAOs found, or `unavailable` (the source is down): paste only. */
export type DaoNameSearchAnswer = {state: 'ok'; items: FoundDao[]} | {state: 'unavailable'};

/** What the field needs: a name search and the DAO behind an address. Injected by the host. */
export interface DaoNameSearch {
    search(term: string): Promise<DaoNameSearchAnswer>;
    /** The DAO that owns an account; null when none or when that cannot be told. Never throws. */
    byAddress(address: string): Promise<FoundDao | null>;
}

/** The shortest name search run. */
const MIN_DAO_NAME_SEARCH = 2;
const SEARCH_DELAY_MS = 300;

/** "Governed by a member list" / "Governed by stakers", from the chain's DAO type. */
export const governedByText = (type: string): string => (type === 'DAO_TYPE_STAKE' || type === 'stake' ? 'Governed by stakers' : 'Governed by a member list');

/** Typed text meant as a BZE address (pasted or being typed): `bze1` and bech32 characters only. A name such as "team1000" is not one. */
const looksLikeAddress = (text: string): boolean => /^bze1[02-9ac-hj-np-z]{10,}$/i.test(text.trim());

const defaultPickedNote = (dao: FoundDao) => `${dao.name} is a DAO: its voters would run this one.`;

const short = (a: string) => (a.length > 18 ? `${a.slice(0, 10)}…${a.slice(-4)}` : a);

/**
 * The admin field of the Create-DAO flow: typing a name lists DAOs (name, "Governed by …", short address);
 * picking one, or pasting the address of one, shows its name and address with a clear button. Pasting any
 * address still works. The value kept is the address, never the typed name. `pickedNote` words the line
 * under a picked DAO (null leaves it out, for hosts that describe the DAO themselves). `onTyped` reports the text
 * in the box (a name being searched included), so a host can tell a name waiting for a pick from an empty field.
 */
export const DaoNameField = ({value, onChange, search, pickedNote = defaultPickedNote, onTyped}: {
    value: string;
    onChange: (address: string) => void;
    search: DaoNameSearch;
    pickedNote?: ((dao: FoundDao) => string) | null;
    onTyped?: (text: string) => void;
}) => {
    const [typed, setTyped] = useState(value);
    const searchSeq = useRef(0);
    const [results, setResults] = useState<DaoNameSearchAnswer | undefined>();
    const [picked, setPicked] = useState<FoundDao | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const seq = useRef(0);
    useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

    const address = value.trim();
    useEffect(() => {
        const mine = ++seq.current;
        if (!/^bze1[02-9ac-hj-np-z]{20,}$/i.test(address)) { setPicked(null); return; }
        search.byAddress(address).then((dao) => { if (mine === seq.current) setPicked(dao); }, () => { if (mine === seq.current) setPicked(null); });
    }, [address, search]);

    const type = (text: string) => {
        setTyped(text);
        onTyped?.(text);
        if (timer.current) clearTimeout(timer.current);
        // whatever was asked before is stale now
        const mine = ++searchSeq.current;
        if (text.trim() === '' || looksLikeAddress(text)) {
            setResults(undefined);
            onChange(text);
            return;
        }
        // a name: the form has no admin until a DAO is picked
        onChange('');
        if (text.trim().length < MIN_DAO_NAME_SEARCH) { setResults(undefined); return; }
        timer.current = setTimeout(() => {
            search.search(text.trim()).then(
                (answer) => { if (mine === searchSeq.current) setResults(answer); },
                () => { if (mine === searchSeq.current) setResults({state: 'unavailable'}); },
            );
        }, SEARCH_DELAY_MS);
    };
    const pick = (dao: FoundDao) => {
        searchSeq.current++;
        setTyped(dao.address);
        onTyped?.(dao.address);
        setResults(undefined);
        onChange(dao.address);
    };
    const clear = () => {
        searchSeq.current++;
        setTyped('');
        onTyped?.('');
        setResults(undefined);
        onChange('');
    };

    if (picked && address !== '') {
        return (
            <Flex direction="column" gap="8px" data-testid="admin-picked">
                <Flex align="center" gap="12px" px="14px" py="10px" borderRadius="hg.md" borderWidth="1px" borderColor="app.border" bg="hg.inset" minW="0">
                    <Flex direction="column" gap="2px" minW="0" flex="1">
                        <chakra.strong fontSize="15px" overflowWrap="anywhere" data-testid="admin-picked-name">{picked.name}</chakra.strong>
                        <chakra.span fontSize="12px" color="hg.text.faint">{picked.governed} · <chakra.span fontFamily="mono" title={picked.address}>{short(picked.address)}</chakra.span></chakra.span>
                    </Flex>
                    <CloseButton size="sm" aria-label="Clear the admin" onClick={clear} data-testid="admin-clear"/>
                </Flex>
                {pickedNote && <chakra.span fontSize="13px" color="hg.text.secondary" data-testid="admin-dao-line">{pickedNote(picked)}</chakra.span>}
            </Flex>
        );
    }

    const items = results?.state === 'ok' ? results.items : [];
    return (
        <Flex direction="column" gap="8px" minW="0">
            <TextInput
                value={typed}
                onChange={(e) => type(e.target.value)}
                placeholder="Search a DAO by name, or paste bze1…"
                autoCapitalize="none"
                spellCheck={false}
                aria-label="Admin DAO or address"
                data-testid="admin-field"
            />
            {items.length > 0 && (
                <chakra.ul m="0" p="4px" listStyleType="none" borderRadius="hg.md" borderWidth="1px" borderColor="hg.hairline" bg="hg.card" display="flex" flexDirection="column" gap="2px" data-testid="admin-results">
                    {items.map((d) => (
                        <li key={d.id}>
                            <chakra.button
                                type="button" w="100%" display="flex" gap="12px" alignItems="center" justifyContent="space-between" textAlign="start" px="10px" py="8px" minH="44px" borderRadius="10px"
                                bg="transparent" cursor="pointer" _hover={{bg: 'hg.hoverFill'}} onClick={() => pick(d)} data-testid={`admin-result-${d.id}`}
                            >
                                <Flex direction="column" gap="2px" minW="0">
                                    <chakra.strong fontSize="14px" overflowWrap="anywhere">{d.name}</chakra.strong>
                                    <chakra.span fontSize="12px" color="hg.text.faint">{d.governed}</chakra.span>
                                </Flex>
                                <chakra.span fontFamily="mono" fontSize="12px" color="hg.text.secondary" flex="none" title={d.address}>{short(d.address)}</chakra.span>
                            </chakra.button>
                        </li>
                    ))}
                </chakra.ul>
            )}
            {results?.state === 'ok' && items.length === 0 && <chakra.span fontSize="12px" color="hg.text.faint" data-testid="admin-no-results">No DAO by that name. You can paste an address instead.</chakra.span>}
            {results?.state === 'unavailable' && <chakra.span fontSize="12px" color="hg.text.faint" data-testid="admin-search-down">Searching by name is not available right now. Paste the address instead.</chakra.span>}
        </Flex>
    );
};
