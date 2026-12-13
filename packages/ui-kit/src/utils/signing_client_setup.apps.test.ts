import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bze, cosmos, ibc } from '@bze/bzejs'
import { hasMsgCodec } from './signing_client_setup'

// Every message an app builds with a bzejs MessageComposer must have an encoder in the signing
// client, or signing stops with "No encoder found for type" before the wallet even opens.
// The test reads the app sources, finds the composer methods they use, builds each message
// through the real composer and asks the public `hasMsgCodec` whether the signing client knows it.
// (turbo.json of this package lists the app sources as inputs, so the check also runs on app-only changes.)

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const ROOTS: Record<string, unknown> = { bze, cosmos, ibc }

type Source = { path: string; text: string }

/** The non-test TypeScript sources of every app and of the ui-kit. */
const readSources = (): Source[] => {
    const dirs = [join(REPO_ROOT, 'packages/ui-kit/src'), ...readdirSync(join(REPO_ROOT, 'apps')).map((app) => join(REPO_ROOT, 'apps', app, 'src'))]
    return dirs.flatMap((dir) => {
        try {
            return (readdirSync(dir, { recursive: true }) as string[])
                .filter((f) => /\.tsx?$/.test(f) && !/\.(test|spec)\.tsx?$/.test(f) && !f.includes('node_modules'))
                .map((f) => ({ path: relative(REPO_ROOT, join(dir, f)), text: readFileSync(join(dir, f), 'utf8') }))
        } catch {
            return [] // an app without a src folder
        }
    })
}

type Use = { path: string; namespace: string; method: string }

/** `const { a, b: alias } = bze.x.MessageComposer.withTypeUrl` and `bze.x.MessageComposer.withTypeUrl.a(` */
const composerUses = (sources: Source[]): Use[] => {
    const uses: Use[] = []
    for (const { path, text } of sources) {
        for (const m of text.matchAll(/\{([\w\s,:]+)\}\s*=\s*([\w.]+)\.MessageComposer\.withTypeUrl\b/g)) {
            for (const part of m[1].split(',')) {
                const method = part.split(':')[0].trim()
                if (method) uses.push({ path, namespace: m[2], method })
            }
        }
        for (const m of text.matchAll(/([\w.]+)\.MessageComposer\.withTypeUrl\.(\w+)\(/g)) {
            uses.push({ path, namespace: m[1], method: m[2] })
        }
    }
    return uses
}

const composerOf = (namespace: string): Record<string, (value: unknown) => { typeUrl: string }> | undefined => {
    const node = namespace.split('.').reduce<any>((acc, key) => acc?.[key], ROOTS)
    return node?.MessageComposer?.withTypeUrl
}

describe('messages the apps send', () => {
    const uses = composerUses(readSources())

    it('finds the messages the apps send (guards the scan itself)', () => {
        expect(uses.length).toBeGreaterThan(20)
        expect(uses.map((u) => u.method)).toEqual(expect.arrayContaining(['mint', 'multiSwap', 'send']))
    })

    it('has an encoder in the signing client for every one of them', () => {
        const missing = new Set<string>()
        for (const { path, namespace, method } of uses) {
            const build = composerOf(namespace)?.[method]
            if (!build) {
                missing.add(`${namespace}.${method} (${path}): not a bzejs composer method, the scan cannot read it`)
                continue
            }
            const { typeUrl } = build({})
            if (!hasMsgCodec(typeUrl)) missing.add(`${typeUrl} (${path})`)
        }
        expect([...missing].sort()).toEqual([])
    })
})
