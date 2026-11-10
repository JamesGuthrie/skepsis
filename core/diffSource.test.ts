/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, you can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright Oxide Computer Company
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildDiffSource, commentsAllowed, detectVcs, resolveDiff } from './diffSource.ts'
import { isolateVcsConfig, requireJj, run } from '../testUtil.ts'

const home = await isolateVcsConfig()
let tmp: string

beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'skepsis-diffsource-test-'))
})

afterAll(async () => {
  if (tmp) await rm(tmp, { recursive: true, force: true })
  await rm(home, { recursive: true, force: true })
})

describe('--interdiff checks', () => {
  const cwd = '/nonexistent'
  it('needs jj', () => {
    expect(() =>
      buildDiffSource({ cwd, vcs: 'git', interdiff: true, from: 'a', to: 'b' }),
    ).toThrow('--interdiff needs jj')
  })

  it("can't be combined with -r", () => {
    expect(() =>
      buildDiffSource({ cwd, vcs: 'jj', interdiff: true, revisions: '@' }),
    ).toThrow("--interdiff can't be combined with -r")
  })

  it('needs -f or -t', () => {
    expect(() => buildDiffSource({ cwd, vcs: 'jj', interdiff: true })).toThrow(
      '--interdiff needs -f, -t, or both',
    )
  })

  it('has no endpoints', () => {
    expect(buildDiffSource({ cwd, vcs: 'jj', interdiff: true, from: 'a' })).toMatchObject({
      range: { kind: 'interdiff', from: 'a', to: '@' },
      displayArgs: ['--from', 'a'],
      toWorkingCopy: true,
    })
  })
})

// None of these touch the process's cwd, which is the skepsis checkout.
describe('in a repo other than the process cwd', () => {
  it('detects jj and git', async () => {
    await requireJj()
    const jjRepo = join(tmp, 'jj')
    await run('jj', ['git', 'init', jjRepo], tmp)
    const gitRepo = join(tmp, 'git')
    await run('git', ['init', '-q', gitRepo], tmp)
    expect(detectVcs(jjRepo)).toBe('jj')
    expect(detectVcs(gitRepo)).toBe('git')
    expect(() => detectVcs(tmp)).toThrow('Not in a jj or git repository')
  })

  it("resolves the default git diff's base there", async () => {
    const repo = join(tmp, 'git-base')
    await run('git', ['init', '-q', '-b', 'main', repo], tmp)
    await writeFile(join(repo, 'f.txt'), 'a\n')
    await run('git', ['add', '.'], repo)
    await run('git', ['commit', '-qm', 'base'], repo)
    const base = (await run('git', ['rev-parse', 'HEAD'], repo)).stdout.trim()
    await run('git', ['checkout', '-qb', 'feature'], repo)
    await writeFile(join(repo, 'f.txt'), 'b\n')
    await run('git', ['commit', '-qam', 'feature'], repo)

    const spec = buildDiffSource({ cwd: repo, vcs: 'git' })
    expect(spec).toEqual({
      vcs: 'git',
      range: { kind: 'mergeBase', with: 'main' },
      displayArgs: ['--merge-base', 'main'],
      toWorkingCopy: true,
      files: [],
    })
    expect(await resolveDiff(spec, repo)).toEqual({
      vcs: 'git',
      interdiff: false,
      files: [],
      args: [base],
      snapshot: { left: base, right: 'workingCopy' },
    })

    // Advance main and rebase feature onto it: a second resolveDiff picks up the new base.
    await run('git', ['checkout', '-q', 'main'], repo)
    await writeFile(join(repo, 'up.txt'), 'upstream\n')
    await run('git', ['add', '.'], repo)
    await run('git', ['commit', '-qm', 'upstream'], repo)
    const newBase = (await run('git', ['rev-parse', 'HEAD'], repo)).stdout.trim()
    await run('git', ['checkout', '-q', 'feature'], repo)
    await run('git', ['rebase', '-q', 'main'], repo)

    expect(await resolveDiff(spec, repo)).toEqual({
      vcs: 'git',
      interdiff: false,
      files: [],
      args: [newBase],
      snapshot: { left: newBase, right: 'workingCopy' },
    })
  })

  it("passes on git's error outside a repo", () => {
    expect(() => buildDiffSource({ cwd: tmp, vcs: 'git' })).toThrow(/not a git repository/)
  })
})

it('allows comments only in a diff, not an interdiff or a patch, that ends at the working copy', () => {
  const src = {
    vcs: 'jj' as const,
    range: { kind: 'single' as const, rev: '@' },
    files: [],
    displayArgs: ['-r', '@'],
  }
  expect(commentsAllowed({ ...src, toWorkingCopy: true })).toBe(true)
  expect(commentsAllowed({ ...src, toWorkingCopy: false })).toBe(false)
  expect(
    commentsAllowed({
      ...src,
      range: { kind: 'interdiff', from: 'a', to: '@' },
      toWorkingCopy: true,
    }),
  ).toBe(false)
  expect(commentsAllowed({ vcs: null, label: 'patch', read: () => '' })).toBe(false)
})
