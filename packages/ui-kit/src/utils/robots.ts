/**
 * Search-engine robots rules for the apps' Next.js metadata.
 *
 * A testnet build is never indexed nor followed: every app's root layout sets the testnet floor
 * (`noindex, nofollow`) and every page or sub-layout that sets its own `robots` passes it through
 * `tightenRobots`. Next.js replaces the layout's `robots` with the page's, so a page saying
 * `{index: false, follow: true}` would otherwise reopen `follow` on testnet. A page may tighten
 * the floor, never loosen it. On mainnet the floor is empty and a page's rules pass unchanged.
 */

/** The rules Next.js reads from `robots` (`index` and `follow` default to true; other keys kept). */
export interface RobotsRules {
    index?: boolean
    follow?: boolean
    googleBot?: string | RobotsRules
}

/** A `robots` value as Next.js metadata takes it: rules, a raw string ("noindex, nofollow") or none. */
export type RobotsValue<T extends RobotsRules = RobotsRules> = T | string | null | undefined

/** What a testnet build tells every crawler. */
export const TESTNET_ROBOTS = { index: false, follow: false } as const

/** The robots floor of a build: `noindex, nofollow` on testnet, none on mainnet. */
export const robotsFloor = (testnet: boolean): typeof TESTNET_ROBOTS | undefined =>
    testnet ? { ...TESTNET_ROBOTS } : undefined

/** Whether `robots` allows indexing and following (a string is read for `noindex` / `nofollow` / `none`). */
function allowed(robots: RobotsValue): { index: boolean; follow: boolean } {
    if (!robots) return { index: true, follow: true }
    if (typeof robots === 'string') {
        const words = robots.toLowerCase().split(',').map((word) => word.trim())
        const none = words.includes('none')
        return { index: !none && !words.includes('noindex'), follow: !none && !words.includes('nofollow') }
    }

    return { index: robots.index !== false, follow: robots.follow !== false }
}

/**
 * `page`'s robots, never looser than `floor`: each of `index` and `follow` is on only when both
 * allow it. Without a restricting floor `page` comes back as it is. Other rules of `page`
 * (`nocache`, `max-snippet`…) are kept, and its `googleBot` gets the same floor.
 */
export function tightenRobots<T extends RobotsRules>(floor: RobotsValue, page: RobotsValue<T>): RobotsValue<T> | RobotsRules {
    const min = allowed(floor)
    if (min.index && min.follow) return page

    const own = allowed(page)
    const rules = { index: min.index && own.index, follow: min.follow && own.follow }
    if (!page || typeof page === 'string') return rules

    const tightened: RobotsRules = { ...page, ...rules }
    if (page.googleBot !== undefined) tightened.googleBot = tightenRobots(floor, page.googleBot) ?? undefined

    return tightened
}

/** Whether this is a testnet build (`NEXT_PUBLIC_CHAIN_IS_TESTNET`, inlined at build time). */
export function isTestnetBuild(): boolean {
    const raw = process.env.NEXT_PUBLIC_CHAIN_IS_TESTNET
    return raw === 'true' || raw === '1'
}

/**
 * The `robots` an app's metadata sets: a root layout passes nothing and gets the build's floor, a
 * page or sub-layout passes its own rules and gets them tightened to the floor.
 */
export function appRobots<T extends RobotsRules>(page?: RobotsValue<T>, testnet: boolean = isTestnetBuild()): RobotsValue<T> | RobotsRules {
    return tightenRobots(robotsFloor(testnet), page)
}
