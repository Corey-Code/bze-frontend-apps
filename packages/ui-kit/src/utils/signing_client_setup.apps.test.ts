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
//
// Messages are also built without a composer: from a bzejs message object (`MsgVote.typeUrl`, as
// utils/dao/msgs.ts does) or with the type URL written out (`typeUrl: '/cosmos.bank.v1beta1.MsgSend'`).
// The second half of this file reads those two forms: every `Msg*.typeUrl` is followed through its
// import to the bzejs object, and every type URL written in a source must have an encoder unless its
// file only reads messages (READ_ONLY_FILES).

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

type Use = { path: string; namespace: string; kind: string; method: string }

const FORM = '(withTypeUrl|fromPartial)'

/** `const { a, b: alias } = bze.x.MessageComposer.withTypeUrl` and `bze.x.MessageComposer.withTypeUrl.a(` (also `fromPartial`). */
const composerUses = (sources: Source[]): Use[] => {
    const uses: Use[] = []
    for (const { path, text } of sources) {
        for (const m of text.matchAll(new RegExp(`\\{([\\w\\s,:]+)\\}\\s*=\\s*([\\w.]+)\\.MessageComposer\\.${FORM}\\b`, 'g'))) {
            for (const part of m[1].split(',')) {
                const method = part.split(':')[0].trim()
                if (method) uses.push({ path, namespace: m[2], kind: m[3], method })
            }
        }
        for (const m of text.matchAll(new RegExp(`([\\w.]+)\\.MessageComposer\\.${FORM}\\.(\\w+)\\(`, 'g'))) {
            uses.push({ path, namespace: m[1], kind: m[2], method: m[3] })
        }
    }
    return uses
}

/** Files where `MessageComposer` appears more often than the two forms above account for: the scan cannot read those. */
const unreadableForms = (sources: Source[]): string[] =>
    sources.flatMap(({ path, text }) => {
        const raw = (text.match(/MessageComposer/g) ?? []).length
        const read = [...text.matchAll(new RegExp(`\\{([\\w\\s,:]+)\\}\\s*=\\s*([\\w.]+)\\.MessageComposer\\.${FORM}\\b`, 'g'))].length
            + [...text.matchAll(new RegExp(`([\\w.]+)\\.MessageComposer\\.${FORM}\\.(\\w+)\\(`, 'g'))].length
        return raw > read ? [`${path}: ${raw} MessageComposer uses, the scan reads ${read}`] : []
    })

const composerOf = (namespace: string, kind: string): Record<string, (value: unknown) => { typeUrl: string }> | undefined => {
    const node = namespace.split('.').reduce<any>((acc, key) => acc?.[key], ROOTS)
    return node?.MessageComposer?.[kind]
}

describe('messages the apps send', () => {
    const sources = readSources()
    const uses = composerUses(sources)

    it('finds the messages the apps send (guards the scan itself)', () => {
        expect(uses.length).toBeGreaterThan(20)
        expect(uses.map((u) => u.method)).toEqual(expect.arrayContaining(['mint', 'multiSwap', 'send']))
    })

    it('reads every MessageComposer use in the sources', () => {
        expect(unreadableForms(sources)).toEqual([])
    })

    it('has an encoder in the signing client for every one of them', () => {
        const missing = new Set<string>()
        for (const { path, namespace, kind, method } of uses) {
            const build = composerOf(namespace, kind)?.[method]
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

type TypeUrlUse = { path: string; name: string; typeUrl?: string }

/** `import { MsgA, MsgB as Other } from '@bze/bzejs/bze/dao/tx'` → local name → the bzejs object's type URL. */
const importedMsgTypeUrls = (text: string): Map<string, string | undefined> => {
    const found = new Map<string, string | undefined>()
    for (const m of text.matchAll(/import\s*(?:type\s*)?\{([^}]+)\}\s*from\s*['"]@bze\/bzejs\/([\w/]+)['"]/g)) {
        // the module path without its file name is the namespace: bze/dao/tx → bze.dao
        const namespace = m[2].split('/').slice(0, -1)
        const node = namespace.reduce<any>((acc, key) => acc?.[key], ROOTS)
        for (const part of m[1].split(',')) {
            const [imported, local = imported] = part.trim().split(/\s+as\s+/)
            if (!/^Msg\w+$/.test(imported ?? '')) continue
            const typeUrl = node?.[imported]?.typeUrl
            found.set(local, typeof typeUrl === 'string' ? typeUrl : undefined)
        }
    }
    return found
}

/** Every `MsgSomething.typeUrl` in the sources, with the type URL its import leads to (none when it cannot be followed). */
const msgObjectUses = (sources: Source[]): TypeUrlUse[] =>
    sources.flatMap(({ path, text }) => {
        const names = [...new Set([...text.matchAll(/\b(Msg\w+)\.typeUrl\b/g)].map((m) => m[1]))]
        if (names.length === 0) return []
        const imported = importedMsgTypeUrls(text)
        return names.map((name) => ({ path, name, typeUrl: imported.get(name) }))
    })

/** A message type URL written out in a source: '/bze.dao.MsgVote', "/cosmos.bank.v1beta1.MsgSend". */
const WRITTEN_TYPE_URL = /['"`](\/(?:bze|cosmos|ibc)\.[A-Za-z0-9_.]+\.Msg[A-Za-z0-9]+)['"`]/g

/** A message's `…Response` type is never sent, so it needs no encoder. */
const writtenTypeUrls = (sources: Source[]): { path: string; typeUrl: string }[] =>
    sources.flatMap(({ path, text }) => [...new Set([...text.matchAll(WRITTEN_TYPE_URL)].map((m) => m[1]))]
        .filter((typeUrl) => !typeUrl.endsWith('Response'))
        .map((typeUrl) => ({ path, typeUrl })))

/**
 * Files that name message types only to read them (a proposal's or a transaction's content from
 * the chain or from Scan) and never build a message to sign. They may name types the apps cannot
 * encode. A file belongs here only for that reason; one that signs must not be listed.
 */
const READ_ONLY_FILES: Record<string, string> = {
    'packages/ui-kit/src/types/gov.ts': 'the type of a governance proposal read from the chain',
    'apps/communities/src/lib/token-activity/tags.ts': 'labels for the transactions Scan lists (IBC relayer messages included)',
    'apps/staking/src/lib/governance/proposal.ts': 'sorts governance proposals read from the chain by their message types',
    'apps/staking/src/lib/governance/describe/ibc.ts': 'describes a governance proposal read from the chain',
    'apps/staking/src/lib/governance/describe/index.ts': 'describes a governance proposal read from the chain',
    'apps/staking/src/lib/governance/describe/modules.ts': 'names modules and actions of type URLs read from the chain',
    'apps/staking/src/lib/governance/describe/params.ts': 'describes a governance proposal read from the chain',
    'apps/staking/src/lib/governance/describe/spend.ts': 'describes a governance proposal read from the chain',
    'apps/staking/src/lib/governance/describe/tokenfactory.ts': 'describes a governance proposal read from the chain',
    'apps/staking/src/lib/governance/describe/tradebin.ts': 'describes a governance proposal read from the chain',
    'apps/staking/src/lib/governance/describe/upgrade.ts': 'describes a governance proposal read from the chain',
}

describe('messages the apps build without a composer', () => {
    const sources = readSources()
    const objectUses = msgObjectUses(sources)
    const written = writtenTypeUrls(sources)

    it('finds both forms in the sources (guards the scan itself)', () => {
        expect(objectUses.map((u) => u.name)).toEqual(expect.arrayContaining(['MsgCreateDao', 'MsgSubmitProposal', 'MsgVote']))
        expect(objectUses).toContainEqual({ path: 'packages/ui-kit/src/utils/dao/msgs.ts', name: 'MsgVote', typeUrl: '/bze.dao.MsgVote' })
        expect(written.map((w) => w.typeUrl)).toEqual(expect.arrayContaining(['/cosmos.bank.v1beta1.MsgSend', '/cosmos.bank.v1beta1.MsgMultiSend']))
    })

    it('follows every Msg*.typeUrl to its bzejs message', () => {
        const unread = objectUses.filter((u) => u.typeUrl === undefined).map((u) => `${u.name}.typeUrl (${u.path}): not imported by name from a @bze/bzejs module, the scan cannot read it`)
        expect(unread.sort()).toEqual([])
    })

    it('has an encoder in the signing client for every Msg*.typeUrl', () => {
        const missing = objectUses.filter((u) => u.typeUrl !== undefined && !hasMsgCodec(u.typeUrl)).map((u) => `${u.typeUrl} (${u.name}.typeUrl in ${u.path})`)
        expect(missing.sort()).toEqual([])
    })

    it('has an encoder for every type URL written in a file that is not read-only', () => {
        const missing = written
            .filter(({ path, typeUrl }) => !(path in READ_ONLY_FILES) && !hasMsgCodec(typeUrl))
            .map(({ path, typeUrl }) => `${typeUrl} (${path}): add its encoder to ALL_MSG_TYPES, or list the file in READ_ONLY_FILES if it only reads messages`)
        expect(missing.sort()).toEqual([])
    })

    it('keeps the read-only list honest: each file exists and still names a type the apps cannot encode', () => {
        const stale = Object.keys(READ_ONLY_FILES).filter((path) => !written.some((w) => w.path === path && !hasMsgCodec(w.typeUrl)))
        expect(stale).toEqual([])
    })
})
