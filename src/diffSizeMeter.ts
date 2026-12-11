/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, you can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright Oxide Computer Company
 */

/** A non-empty 5-pip distribution: 1 <= additions + deletions <= 5. */
export type DiffSizeMeter =
  | { readonly additions: 0; readonly deletions: 1 | 2 | 3 | 4 | 5 }
  | { readonly additions: 1; readonly deletions: 0 | 1 | 2 | 3 | 4 }
  | { readonly additions: 2; readonly deletions: 0 | 1 | 2 | 3 }
  | { readonly additions: 3; readonly deletions: 0 | 1 | 2 }
  | { readonly additions: 4; readonly deletions: 0 | 1 }
  | { readonly additions: 5; readonly deletions: 0 }

export interface FileDiffStats {
  readonly additions: number
  readonly deletions: number
  readonly generated: boolean
}

export interface FileMeterEntry {
  readonly meter: DiffSizeMeter
  readonly additions: number
  readonly deletions: number
}

export interface DiffSizeMeterSet {
  readonly scale: number
  readonly files: ReadonlyMap<string, FileMeterEntry>
  readonly stats: ReadonlyMap<string, FileDiffStats>
}

export const METER_ICON_WIDTH = 28
export const METER_ICON_HEIGHT = 14

/** Minimum denominator so tiny diffs do not light up at 5 pips. */
const MIN_SCALE_FLOOR = 50
const QUIET_THRESHOLD = 0.05

type FilledCount = 1 | 2 | 3 | 4 | 5

const ALL_METERS: readonly DiffSizeMeter[] = [
  { additions: 1, deletions: 0 },
  { additions: 0, deletions: 1 },
  { additions: 2, deletions: 0 },
  { additions: 1, deletions: 1 },
  { additions: 0, deletions: 2 },
  { additions: 3, deletions: 0 },
  { additions: 2, deletions: 1 },
  { additions: 1, deletions: 2 },
  { additions: 0, deletions: 3 },
  { additions: 4, deletions: 0 },
  { additions: 3, deletions: 1 },
  { additions: 2, deletions: 2 },
  { additions: 1, deletions: 3 },
  { additions: 0, deletions: 4 },
  { additions: 5, deletions: 0 },
  { additions: 4, deletions: 1 },
  { additions: 3, deletions: 2 },
  { additions: 2, deletions: 3 },
  { additions: 1, deletions: 4 },
  { additions: 0, deletions: 5 },
]

const METER_BY_KEY = new Map<string, DiffSizeMeter>(
  ALL_METERS.map((m) => [`${m.additions}-${m.deletions}`, m]),
)

export function buildDiffSizeMeters(
  stats: ReadonlyMap<string, FileDiffStats>,
): DiffSizeMeterSet {
  let maxNonGenerated = 0
  for (const s of stats.values()) {
    if (s.generated) continue
    const total = s.additions + s.deletions
    if (total > maxNonGenerated) maxNonGenerated = total
  }
  const scale = Math.max(MIN_SCALE_FLOOR, maxNonGenerated)
  const files = new Map<string, FileMeterEntry>()
  for (const [path, s] of stats) {
    if (s.generated) continue
    const meter = computeMeter(s.additions, s.deletions, scale)
    if (meter) files.set(path, { meter, additions: s.additions, deletions: s.deletions })
  }
  return { scale, files, stats }
}

export function folderDiffSizeMeter(
  meters: DiffSizeMeterSet,
  folder: string,
): FileMeterEntry | null {
  const prefix = folder.endsWith('/') ? folder : `${folder}/`
  let additions = 0
  let deletions = 0
  for (const [path, s] of meters.stats) {
    if (s.generated || !path.startsWith(prefix)) continue
    additions += s.additions
    deletions += s.deletions
  }
  const meter = computeMeter(additions, deletions, meters.scale)
  return meter ? { meter, additions, deletions } : null
}

export function formatDiffStatsTitle(additions: number, deletions: number): string {
  if (additions > 0 && deletions > 0) return `+${additions} -${deletions}`
  if (additions > 0) return `+${additions}`
  if (deletions > 0) return `-${deletions}`
  return '0'
}

export function meterSymbolId(meter: DiffSizeMeter): string {
  return `skepsis-meter-${meter.additions}-${meter.deletions}`
}

export function buildMeterSpriteSymbols(): string {
  return ALL_METERS.map((meter) => {
    const rects: string[] = []
    for (let i = 0; i < 5; i++) {
      const fill =
        i < meter.additions
          ? 'var(--trees-git-added-color)'
          : i < meter.additions + meter.deletions
            ? 'var(--trees-git-deleted-color)'
            : 'var(--trees-border-color)'
      rects.push(`<rect x="${i * 6}" y="5" width="4" height="4" rx="1" fill="${fill}"/>`)
    }
    return `<symbol id="${meterSymbolId(meter)}" viewBox="0 0 ${METER_ICON_WIDTH} ${METER_ICON_HEIGHT}">${rects.join('')}</symbol>`
  }).join('')
}

function filledCount(total: number, scale: number): FilledCount | null {
  if (total <= 0) return null
  const ratio = total / scale
  if (ratio < QUIET_THRESHOLD) return null
  if (ratio < 0.15) return 1
  if (ratio < 0.35) return 2
  if (ratio < 0.6) return 3
  if (ratio < 0.85) return 4
  return 5
}

function computeMeter(
  additions: number,
  deletions: number,
  scale: number,
): DiffSizeMeter | null {
  const total = additions + deletions
  const filled = filledCount(total, scale)
  if (filled === null) return null

  let addPips: number
  let delPips: number
  if (additions === 0) {
    addPips = 0
    delPips = filled
  } else if (deletions === 0) {
    addPips = filled
    delPips = 0
  } else {
    addPips = Math.round((additions / total) * filled)
    delPips = filled - addPips
    // Keep at least one pip for each non-zero side when there is room.
    if (filled >= 2 && addPips === 0) {
      addPips = 1
      delPips = filled - 1
    } else if (filled >= 2 && delPips === 0) {
      delPips = 1
      addPips = filled - 1
    }
  }

  return METER_BY_KEY.get(`${addPips}-${delPips}`) ?? null
}
