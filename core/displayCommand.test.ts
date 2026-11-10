/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, you can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright Oxide Computer Company
 */

import { describe, expect, it } from 'vitest'
import type { DiffSpec } from '../shared/types.ts'
import { displayCommand } from './displayCommand.ts'

const gitSpec = (displayArgs: string[], files: string[] = []): DiffSpec => ({
  vcs: 'git',
  range: { kind: 'opaque', args: displayArgs },
  toWorkingCopy: true,
  files,
  displayArgs,
})

const jjSpec = (
  displayArgs: string[],
  interdiff = false,
  files: string[] = [],
): DiffSpec => ({
  vcs: 'jj',
  range: interdiff
    ? { kind: 'interdiff', from: 'a', to: 'b' }
    : { kind: 'opaque', args: displayArgs },
  toWorkingCopy: true,
  files,
  displayArgs,
})

describe('displayCommand', () => {
  it('leaves plain args unquoted', () => {
    expect(displayCommand(gitSpec(['--merge-base', 'origin/main']))).toBe(
      'git diff --merge-base origin/main',
    )
  })

  it('quotes args with shell metacharacters so the command is runnable', () => {
    expect(displayCommand(jjSpec(['--from', 'fork_point(trunk() | @)']))).toBe(
      "jj diff --from 'fork_point(trunk() | @)'",
    )
  })

  it('escapes single quotes inside quoted args', () => {
    expect(displayCommand(gitSpec(["it's"]))).toBe(String.raw`git diff 'it'\''s'`)
  })

  it('shows jj interdiff as such', () => {
    expect(displayCommand(jjSpec(['--from', 'a', '--to', 'b'], true))).toBe(
      'jj interdiff --from a --to b',
    )
  })

  it('quotes file paths after --', () => {
    expect(displayCommand(gitSpec(['main'], ['src/app.ts', 'my file.txt']))).toBe(
      "git diff main -- src/app.ts 'my file.txt'",
    )
  })

  it("shows a patch's label as it is", () => {
    expect(displayCommand({ vcs: null, label: 'gh pr diff 12', read: () => '' })).toBe(
      'gh pr diff 12',
    )
  })
})
