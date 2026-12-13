/**
 * The word that fits a count, without the count: `plural(1, 'member', 'members')`
 * → `member`, any other count → `members`. Use it for nouns
 * (`${n} ${plural(n, 'member', 'members')}`), verbs (`plural(n, 'is', 'are')`)
 * or whole sentences.
 */
export function plural(n: number, one: string, many: string): string {
    return n === 1 ? one : many;
}
