'use client';

import {useEffect} from 'react';
import {chakra, Flex} from '@chakra-ui/react';
import {LuArrowDownLeft, LuArrowLeftRight, LuArrowUpRight} from 'react-icons/lu';
import {AppLink, getExplorerBlockURL, getExplorerTxURL, Shimmer} from '@bze/bze-ui-kit';
import {Pagination, PrevNext} from '@/components/ui/pagination';
import {useNow} from '@/hooks/useNow';
import {usePagedList} from '@/hooks/usePagedList';
import {useTreasuryUrl} from '@/hooks/useTreasuryUrl';
import {historyTime} from '@/lib/dao-history';
import {formatDateTime} from '@/lib/format';
import {clampPage, cursorCount, rangeCount} from '@/lib/pagination';
import {
    ACTIVITY_CATEGORIES, categoryWord, describeActivity, loadTreasuryPage, TREASURY_PAGE,
    type ActivityCategory, type TreasuryPage, type TreasuryScan,
} from '@/lib/treasury-activity';
import {Card} from './bits';
import {ScanRetry} from './panel';
import {useCoinFormat} from './use-coin-format';

interface TreasuryTabProps {
    scan: TreasuryScan;
    daoId: string;
    daoAddress: string;
    /** The tokens the treasury holds now: the token filter's choices. */
    denoms: string[];
    nameOf: (address: string) => string | undefined;
}

const selectStyle = {
    h: '36px',
    px: '10px',
    borderRadius: '10px',
    borderWidth: '1px',
    borderColor: 'hg.lineStrong',
    bg: 'hg.inset',
    color: 'fg',
    fontSize: '14px',
    cursor: 'pointer',
} as const;

/**
 * The money that moved in and out of the DAO's account, newest first, in one card: the filters (kind, token, money in
 * only), then one row per transaction (or block) with its time, what it was, the change to each balance and an Explorer
 * link. Numbered pages with Scan's total (`?tab=treasury&page=2`, the filters next to it), Prev / Next with an older Scan;
 * Scan is the only source, so a failure offers a retry.
 */
export const TreasuryTab = ({scan, daoId, daoAddress, denoms, nameOf}: TreasuryTabProps) => {
    const nowMs = useNow();
    const coins = useCoinFormat();
    const {query, pushPage, replacePage, setFilters} = useTreasuryUrl(daoId);
    const filters = {category: query.category, denom: query.denom, incoming: query.incoming};
    const scope = `${daoId}|${filters.category ?? ''}|${filters.denom ?? ''}|${filters.incoming ? 1 : 0}`;
    const list = usePagedList<TreasuryPage>(scope, query.page, TREASURY_PAGE, (position) => loadTreasuryPage(scan, daoAddress, filters, position), daoId);

    const lastPage = list.pastEnd;
    useEffect(() => {
        if (lastPage !== null) replacePage(lastPage);
    }, [lastPage, replacePage]);

    const loading = list.loading || list.pastEnd !== null;
    const failed = !!list.error;
    const items = list.items;
    const empty = !loading && !failed && items.length === 0;
    const filtered = !!(filters.category || filters.denom || filters.incoming);
    const tokens = filters.denom && !denoms.includes(filters.denom) ? [...denoms, filters.denom] : denoms;

    const footer = () => {
        if (empty || failed) return null;
        const count = (text: string) => (list.loading ? ' ' : text);
        if (list.mode === 'pages' && list.pages !== null) {
            const shown = clampPage(query.page, list.pages);
            return (
                <Pagination
                    page={shown}
                    pages={list.pages}
                    onPage={pushPage}
                    busy={list.loading}
                    count={count(rangeCount({page: shown, pageSize: TREASURY_PAGE, rows: items.length, total: list.total ?? 0, one: 'transaction', many: 'transactions'}))}
                />
            );
        }
        if (list.mode === 'cursor') {
            return <PrevNext hasPrev={list.hasPrev} hasNext={list.hasNext} onPrev={list.goPrev} onNext={list.goNext} busy={list.loading} count={count(cursorCount(list.page))} />;
        }
        return null;
    };

    return (
        <Card gap="12px" testId="treasury-tab">
            <Flex gap="10px" wrap="wrap" align="center" data-testid="treasury-filters">
                <chakra.select
                    {...selectStyle}
                    aria-label="Kind"
                    value={filters.category ?? ''}
                    onChange={(e) => setFilters({category: (e.target.value || null) as ActivityCategory | null})}
                    data-testid="treasury-category"
                >
                    <option value="">All kinds</option>
                    {ACTIVITY_CATEGORIES.map((c) => <option key={c} value={c}>{categoryWord(c)}</option>)}
                </chakra.select>
                <chakra.select
                    {...selectStyle}
                    aria-label="Token"
                    value={filters.denom ?? ''}
                    onChange={(e) => setFilters({denom: e.target.value || null})}
                    data-testid="treasury-denom"
                >
                    <option value="">All tokens</option>
                    {tokens.map((d) => <option key={d} value={d}>{coins.ticker(d)}</option>)}
                </chakra.select>
                <chakra.label display="inline-flex" alignItems="center" gap="8px" fontSize="14px" color="hg.text.secondary" cursor="pointer">
                    <input type="checkbox" checked={filters.incoming} onChange={(e) => setFilters({incoming: e.target.checked})} data-testid="treasury-incoming" />
                    Money in only
                </chakra.label>
            </Flex>
            {loading && <Shimmer h="80px" borderRadius="12px" aria-hidden />}
            {!loading && failed && <ScanRetry what="The treasury's activity" onRetry={list.retry} />}
            {empty && (
                <chakra.p m="0" fontSize="14px" color="fg.muted" data-testid="treasury-empty">
                    {filtered ? 'Nothing matches these filters.' : "No money has moved in or out of this DAO's treasury yet."}
                </chakra.p>
            )}
            {!loading && items.length > 0 && (
                <chakra.ol m="0" p="0" listStyleType="none">
                    {items.map((row, i) => {
                        const described = describeActivity(row, {formatCoin: coins.format, nameOf});
                        const href = row.tx_hash ? getExplorerTxURL(row.tx_hash) : getExplorerBlockURL(row.height);
                        const when = historyTime(row.time, nowMs);
                        const ins = described.amounts.some((a) => a.direction === 'in');
                        const outs = described.amounts.some((a) => a.direction === 'out');
                        const Icon = ins && !outs ? LuArrowDownLeft : outs && !ins ? LuArrowUpRight : LuArrowLeftRight;
                        return (
                            <chakra.li
                                key={`${row.height}-${row.tx_index}`}
                                display="grid"
                                gridTemplateColumns={{base: '36px minmax(0, 1fr)', md: '120px 40px minmax(0, 1fr) auto'}}
                                gap={{base: '4px 12px', md: '14px'}}
                                alignItems="flex-start"
                                pt={i === 0 ? '6px' : '16px'}
                                pb="16px"
                                borderTopWidth={i === 0 ? '0' : '1px'}
                                borderColor="hg.divider"
                                data-testid="treasury-item"
                            >
                                <chakra.span display={{base: 'none', md: 'block'}} fontSize="13px" color="hg.text.faint" pt="9px" title={formatDateTime(row.time, new Date(nowMs))}>{when}</chakra.span>
                                <chakra.span boxSize="36px" borderRadius="10px" bg="color-mix(in srgb, var(--chakra-colors-hg-accent) 12%, transparent)" color="hg.link" display="inline-flex" alignItems="center" justifyContent="center" aria-hidden>
                                    <Icon size={17} />
                                </chakra.span>
                                <Flex direction="column" gap="3px" minW="0">
                                    <chakra.span display={{base: 'block', md: 'none'}} fontSize="12px" color="hg.text.faint">{when}</chakra.span>
                                    <chakra.strong fontSize="15px" overflowWrap="anywhere" data-testid="treasury-title">{described.title}</chakra.strong>
                                    <chakra.span fontSize="14px" color="hg.text.secondary" overflowWrap="anywhere" data-testid="treasury-amounts">
                                        {described.amounts.length > 0 ? described.amounts.map((a) => a.text).join(' · ') : 'No balance change'}
                                    </chakra.span>
                                    {described.failed && <chakra.span fontSize="12px" color="hg.text.faint" data-testid="treasury-failed">The transaction failed</chakra.span>}
                                </Flex>
                                <chakra.span pt={{base: '0', md: '5px'}} gridColumn={{base: '2', md: 'auto'}} data-testid="treasury-link">
                                    <AppLink app="explorer" href={href}>Explorer</AppLink>
                                </chakra.span>
                            </chakra.li>
                        );
                    })}
                </chakra.ol>
            )}
            {footer()}
        </Card>
    );
};
