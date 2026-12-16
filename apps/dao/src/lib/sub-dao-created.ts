import type {Dao} from '@bze/bze-ui-kit';

/**
 * Where the DAOs a proposal (or an admin's run) created are found once it ran. The id of a new DAO is only known at
 * execution (the chain's counter + 1), so it is read back: from the events of the transaction that ran it (its hash
 * from BZE Scan's record of the proposal, or the admin's own transaction), else from the chain's list of the DAOs the
 * parent runs, matched by name and creation time.
 */
export interface SubDaoLookup {
    /** The events of a transaction, as the node keeps it. */
    txEvents(txHash: string): Promise<unknown>;
    /** Every DAO an address administers (the chain's `daos_by_admin`). */
    daosByAdmin(admin: string): Promise<Pick<Dao, 'id' | 'name' | 'created_at'>[]>;
    /** A DAO by id, to name what a transaction created. */
    getDao(id: string): Promise<Pick<Dao, 'id' | 'name'> | null>;
}

interface RawEvent {
    type?: string;
    attributes?: {key?: string; value?: string}[];
}

const unquote = (value: string | undefined): string => {
    if (value === undefined) return '';
    try {
        const parsed: unknown = JSON.parse(value);
        return typeof parsed === 'string' || typeof parsed === 'number' ? String(parsed) : '';
    } catch {
        return value;
    }
};

/** Every DAO a transaction's events say was created with `admin` as its admin, in order (typed events: JSON-quoted values). */
function createdDaoIds(events: unknown, admin: string): string[] {
    if (!Array.isArray(events)) return [];
    const ids: string[] = [];
    for (const event of events as RawEvent[]) {
        if (!event?.type?.endsWith('EventDaoCreated')) continue;
        const attr = (name: string) => unquote(event.attributes?.find((a) => a.key === name)?.value);
        const id = attr('id');
        if (/^\d+$/.test(id) && attr('admin') === admin) ids.push(id);
    }
    return ids;
}

/**
 * The new DAO of each "Create a SubDAO" action (`names`, in order), null where it cannot be told. The transaction's
 * events are trusted when they name exactly as many new DAOs of the parent as there are actions; otherwise each name is
 * looked up among the parent's DAOs created at or after `since` (unix seconds), and only a single match counts.
 * Never throws: a failed read is a null.
 */
export async function findCreatedSubDaos(
    deps: Pick<SubDaoLookup, 'txEvents' | 'daosByAdmin'>,
    input: {parent: string; names: readonly string[]; txHash: string | null; since: number | null},
): Promise<({id: string} | null)[]> {
    const {parent, names, txHash, since} = input;
    if (txHash) {
        try {
            const ids = createdDaoIds(await deps.txEvents(txHash), parent);
            if (ids.length === names.length) return ids.map((id) => ({id}));
        } catch {
            // the node may have pruned it: the chain's list is next
        }
    }
    try {
        const daos = await deps.daosByAdmin(parent);
        return names.map((name) => {
            const matches = daos.filter((d) => d.name === name && (since === null || Number(d.created_at) >= since));
            return matches.length === 1 ? {id: matches[0].id} : null;
        });
    } catch {
        return names.map(() => null);
    }
}

/** What an admin's run created as SubDAOs of `parent`, named from the chain (the name is left out when it cannot be read). */
export async function createdByTx(deps: SubDaoLookup, txHash: string, parent: string): Promise<{id: string; name: string | null}[]> {
    const ids = createdDaoIds(await deps.txEvents(txHash), parent);
    return Promise.all(ids.map(async (id) => {
        try {
            return {id, name: (await deps.getDao(id))?.name ?? null};
        } catch {
            return {id, name: null};
        }
    }));
}

/** What the proposal page needs to draw its "Create a SubDAO" cards and to find what they created. */
export interface ProposalSubDaos {
    /** The DAO that creates them (the proposal's DAO). */
    parent: string;
    /** The names, in the order of the actions. */
    names: string[];
    state: 'pending' | 'executed' | 'failed';
    /** The settle transaction, from BZE Scan's record; null when Scan did not say. */
    txHash: string | null;
    /** The submit time (unix seconds): a DAO it created is never older. */
    since: number | null;
}

/** The SubDAO side of a proposal, or null when it creates none. Pure: `actions` are the page's described messages. */
export function proposalSubDaos(
    model: {status: string; submitTime: string | null; outcome: {settledTxHash: string | null} | null},
    actions: readonly {type: string; parent?: string; name?: string}[],
): ProposalSubDaos | null {
    const creates = actions.filter((a) => a.type === 'create_sub_dao');
    if (creates.length === 0 || !creates[0].parent) return null;
    const submitted = model.submitTime ? Date.parse(model.submitTime) : NaN;
    return {
        parent: creates[0].parent,
        names: creates.map((a) => a.name ?? ''),
        state: model.status === 'EXECUTED' ? 'executed' : model.status === 'EXECUTION_FAILED' || model.status === 'EXPIRED' ? 'failed' : 'pending',
        txHash: model.outcome?.settledTxHash ?? null,
        since: Number.isFinite(submitted) ? Math.floor(submitted / 1000) : null,
    };
}

const CREATE_DAO = '/bze.dao.MsgCreateDao';

/** Whether signed messages create a DAO run by the signing DAO: a MsgCreateDao, or one packed in an admin execute. */
export function createsDao(msgs: readonly {typeUrl: string; value?: unknown}[]): boolean {
    return msgs.some((m) => m.typeUrl === CREATE_DAO || ((m.value as {msgs?: {typeUrl?: string}[]} | undefined)?.msgs ?? []).some((inner) => inner?.typeUrl === CREATE_DAO));
}
