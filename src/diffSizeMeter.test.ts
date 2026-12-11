/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, you can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright Oxide Computer Company
 */

import { describe, expect, it } from 'vitest'
import {
  buildDiffSizeMeters,
  buildMeterSpriteSymbols,
  folderDiffSizeMeter,
  formatDiffStatsTitle,
  meterSymbolId,
  type FileDiffStats,
} from './diffSizeMeter.ts'

function statsMap(
  entries: [string, { additions: number; deletions: number; generated?: boolean }][],
): Map<string, FileDiffStats> {
  return new Map(
    entries.map(([path, s]) => [
      path,
      { additions: s.additions, deletions: s.deletions, generated: s.generated ?? false },
    ]),
  )
}

describe('buildDiffSizeMeters', () => {
  it('leaves tiny files quiet in a skewed diff', () => {
    const meters = buildDiffSizeMeters(
      statsMap([
        ['server/engine.ts', { additions: 200, deletions: 100 }],
        ['server/routes.ts', { additions: 2, deletions: 1 }],
        ['server/auth.ts', { additions: 1, deletions: 0 }],
      ]),
    )

    expect(meters.scale).toBe(300)
    expect(meters.files.get('server/engine.ts')?.meter).toEqual({
      additions: 3,
      deletions: 2,
    })
    expect(meters.files.has('server/routes.ts')).toBe(false)
    expect(meters.files.has('server/auth.ts')).toBe(false)
  })

  it('applies the minimum scale floor so small diffs stay quiet', () => {
    const meters = buildDiffSizeMeters(
      statsMap([
        ['a.ts', { additions: 2, deletions: 0 }],
        ['b.ts', { additions: 1, deletions: 1 }],
      ]),
    )

    expect(meters.scale).toBe(50)
    expect(meters.files.size).toBe(0)
  })

  it('excludes generated files from the scale and leaves them unmarked', () => {
    const meters = buildDiffSizeMeters(
      statsMap([
        ['package-lock.json', { additions: 1500, deletions: 900, generated: true }],
        ['src/core.ts', { additions: 100, deletions: 0 }],
        ['src/minor.ts', { additions: 2, deletions: 0 }],
      ]),
    )

    expect(meters.scale).toBe(100)
    expect(meters.files.has('package-lock.json')).toBe(false)
    expect(meters.files.get('src/core.ts')?.meter).toEqual({ additions: 5, deletions: 0 })
    expect(meters.files.has('src/minor.ts')).toBe(false)
  })

  it('omits zero-line diffs such as binary or pure-rename files', () => {
    const meters = buildDiffSizeMeters(
      statsMap([
        ['logo.png', { additions: 0, deletions: 0 }],
        ['renamed.ts', { additions: 0, deletions: 0 }],
        ['core.ts', { additions: 100, deletions: 0 }],
      ]),
    )

    expect(meters.files.has('logo.png')).toBe(false)
    expect(meters.files.has('renamed.ts')).toBe(false)
    expect(meters.files.get('core.ts')?.meter).toEqual({ additions: 5, deletions: 0 })
  })

  it('maps ratios across all five pip tiers', () => {
    const meters = buildDiffSizeMeters(
      statsMap([
        ['t0.ts', { additions: 4, deletions: 0 }],
        ['t1.ts', { additions: 5, deletions: 0 }],
        ['t2.ts', { additions: 15, deletions: 0 }],
        ['t3.ts', { additions: 35, deletions: 0 }],
        ['t4.ts', { additions: 60, deletions: 0 }],
        ['t5.ts', { additions: 100, deletions: 0 }],
      ]),
    )

    expect(meters.files.has('t0.ts')).toBe(false)
    expect(meters.files.get('t1.ts')?.meter).toEqual({ additions: 1, deletions: 0 })
    expect(meters.files.get('t2.ts')?.meter).toEqual({ additions: 2, deletions: 0 })
    expect(meters.files.get('t3.ts')?.meter).toEqual({ additions: 3, deletions: 0 })
    expect(meters.files.get('t4.ts')?.meter).toEqual({ additions: 4, deletions: 0 })
    expect(meters.files.get('t5.ts')?.meter).toEqual({ additions: 5, deletions: 0 })
  })

  it('preserves pure add/delete sides and reserves at least one pip for a small minority side', () => {
    const meters = buildDiffSizeMeters(
      statsMap([
        ['pure-add.ts', { additions: 100, deletions: 0 }],
        ['pure-del.ts', { additions: 0, deletions: 100 }],
        ['mostly-add.ts', { additions: 99, deletions: 1 }],
        ['mostly-del.ts', { additions: 1, deletions: 99 }],
        ['tiny-mixed.ts', { additions: 8, deletions: 2 }],
      ]),
    )

    expect(meters.files.get('pure-add.ts')?.meter).toEqual({ additions: 5, deletions: 0 })
    expect(meters.files.get('pure-del.ts')?.meter).toEqual({ additions: 0, deletions: 5 })
    expect(meters.files.get('mostly-add.ts')?.meter).toEqual({ additions: 4, deletions: 1 })
    expect(meters.files.get('mostly-del.ts')?.meter).toEqual({ additions: 1, deletions: 4 })
    expect(meters.files.get('tiny-mixed.ts')?.meter).toEqual({ additions: 1, deletions: 0 })
  })
})

describe('folderDiffSizeMeter', () => {
  it('sums non-generated descendants, ignores generated files, and caps at 5 pips', () => {
    const meters = buildDiffSizeMeters(
      statsMap([
        ['server/a.ts', { additions: 60, deletions: 20 }],
        ['server/sub/b.ts', { additions: 50, deletions: 10 }],
        ['server/gen.ts', { additions: 500, deletions: 0, generated: true }],
        ['server-extra/c.ts', { additions: 100, deletions: 0 }],
        ['tiny/d.ts', { additions: 1, deletions: 1 }],
      ]),
    )

    const server = folderDiffSizeMeter(meters, 'server')
    expect(server).toEqual({
      meter: { additions: 4, deletions: 1 },
      additions: 110,
      deletions: 30,
    })

    // Folder prefix matching does not bleed into sibling 'server-extra'.
    const serverWithSlash = folderDiffSizeMeter(meters, 'server/')
    expect(serverWithSlash).toEqual(server)

    expect(folderDiffSizeMeter(meters, 'tiny')).toBeNull()
  })
})

describe('formatDiffStatsTitle', () => {
  it('formats non-zero sides and omits zero sides', () => {
    expect(formatDiffStatsTitle(42, 7)).toBe('+42 -7')
    expect(formatDiffStatsTitle(128, 0)).toBe('+128')
    expect(formatDiffStatsTitle(0, 6)).toBe('-6')
    expect(formatDiffStatsTitle(0, 0)).toBe('0')
  })
})

describe('buildMeterSpriteSymbols', () => {
  it('generates a symbol for all 20 valid pip distributions', () => {
    const sheet = buildMeterSpriteSymbols()
    const matches = sheet.match(/<symbol id="skepsis-meter-\d-\d"/g)
    expect(matches).toHaveLength(20)
    expect(sheet).toContain(`id="${meterSymbolId({ additions: 3, deletions: 2 })}"`)
  })
})
