import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SHARE_IMAGE_PATH, shareImageVersion, versionedShareImageUrl } from './share_image'

describe('shareImageVersion', () => {
    let dir = ''
    afterEach(() => {
        if (dir) rmSync(dir, { recursive: true, force: true })
    })

    it('is the first 8 hex digits of the file SHA-256 and changes with the content', () => {
        dir = mkdtempSync(join(tmpdir(), 'share-image-'))
        const file = join(dir, 'og-image.png')

        writeFileSync(file, 'old image')
        const oldVersion = shareImageVersion(file)
        expect(oldVersion).toBe(createHash('sha256').update('old image').digest('hex').slice(0, 8))

        writeFileSync(file, 'new image')
        const newVersion = shareImageVersion(file)
        expect(newVersion).toMatch(/^[0-9a-f]{8}$/)
        expect(newVersion).not.toBe(oldVersion)
    })
})

describe('versionedShareImageUrl', () => {
    it('appends the version to the default share image path', () => {
        expect(versionedShareImageUrl('f8cc6a4e')).toBe(`${SHARE_IMAGE_PATH}?v=f8cc6a4e`)
    })

    it('appends the version to another path', () => {
        expect(versionedShareImageUrl('0a1b2c3d', '/images/other.png')).toBe('/images/other.png?v=0a1b2c3d')
    })

    it.each([undefined, '', 'undefined', 'f8cc 6a4e', 'f8cc6a4e&x=1'])('refuses %j', (version) => {
        expect(() => versionedShareImageUrl(version)).toThrow(/share image version/)
    })
})
