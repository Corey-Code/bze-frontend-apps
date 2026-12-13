import { getFromLocalStorage, removeFromLocalStorage, setInLocalStorage, type CreateDaoDraft } from '@bze/bze-ui-kit'

export const DAO_DRAFT_KEY = 'factory_dao_draft'
export const DAO_DRAFT_TTL = 30 * 24 * 60 * 60

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The saved DAO draft, or undefined when there is none (or it can't be read). */
export function loadDaoDraft(): CreateDaoDraft | undefined {
    const raw = getFromLocalStorage(DAO_DRAFT_KEY)
    if (!raw) return undefined
    try {
        const parsed: unknown = JSON.parse(raw)
        if (!isObject(parsed) || typeof parsed.type !== 'string' || typeof parsed.name !== 'string'
            || typeof parsed.description !== 'string' || typeof parsed.membersText !== 'string'
            || !isObject(parsed.electorate) || !isObject(parsed.rules)) return undefined
        return parsed as unknown as CreateDaoDraft
    } catch {
        return undefined
    }
}

/** Saves the draft for 30 days. */
export function saveDaoDraft(draft: CreateDaoDraft): void {
    setInLocalStorage(DAO_DRAFT_KEY, JSON.stringify(draft), DAO_DRAFT_TTL)
}

export function clearDaoDraft(): void {
    removeFromLocalStorage(DAO_DRAFT_KEY)
}
