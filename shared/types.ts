/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, you can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright Oxide Computer Company
 */

// This file has no run-time imports, so importing a type or constant from it
// loads nothing else. The zod request schemas are in schemas.ts.

import type { FileCommentSyntax } from './reviewComments.ts'

/** The header every API request carries the per-run token in. The page gets
 *  the token from the `#token=` fragment of the URL skepsis prints and opens. */
export const TOKEN_HEADER = 'X-Skepsis-Token'

/** The header `skepsis --reply` carries the per-run reply token in. It's a
 *  separate token so the page's can't post replies and the agent's can't call
 *  anything else. */
export const REPLY_TOKEN_HEADER = 'X-Skepsis-Reply-Token'

// --- Threads ---

/** The server's name for a sent comment, unique within a run. The agent
 *  answers by it, so it's short: `c1`, `c2`, ... */
export type CommentId = string & { readonly __brand: 'CommentId' }

/** A message in a thread, unique across threads within a run */
export type MessageId = number & { readonly __brand: 'MessageId' }

export type Side = 'additions' | 'deletions'

/** A sent comment and what followed it */
export interface Thread {
  id: CommentId
  /** Null for a comment on the diff as a whole. The page always sends from
   *  lines, but the --send contract allows one. */
  anchor: { file: string; side: Side; lines: [number, number] } | null
  /** The selected text, for a comment on part of the lines */
  quote: string | null
  /** The comment that opened the thread, from the reviewer */
  text: string
  /** Everything after it, in the order it arrived */
  messages: { id: MessageId; from: 'reviewer' | 'agent'; text: string }[]
  /** The agent spoke last and the reviewer hasn't read it yet */
  unread: boolean
}

export interface ThreadsResponse {
  threads: Thread[]
}

// --- UI types ---

/** Color scheme. 'system' follows the OS preference in the page and the
 *  terminal's background in the TUI; 'light' and 'dark' force it (e.g. light
 *  diffs on a dark desktop). One list drives the API schema, the toggle, and
 *  the client's data-theme validation. */
export const THEME_MODES = ['light', 'dark', 'system'] as const
export type ThemeMode = (typeof THEME_MODES)[number]

export interface ThemeResponse {
  theme: ThemeMode
}

/** Loopback host names. --send requires --host to be one of them, and /api/send
 *  rejects requests with any other Host header. */
export const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Tab width in columns, and also the default in @pierre/diffs */
export const DEFAULT_TAB_SIZE = 2

// --- VCS types ---

/** The full object id of a fixed revision: a commit, or in git a tree, since
 *  a git diff can start from a bare tree such as the empty tree. */
export type RevisionId = string & { readonly __brand: 'RevisionId' }

/**
 * The revisions at the two ends of one diff response. The page sends it back
 * to /api/file-contents, so hunk expansion reads the revisions its patch came
 * from even if a branch has moved since. The right side is `'workingCopy'`
 * when the diff ends at the working tree (git only; in jj the working copy is
 * the real commit `@`).
 */
export type Snapshot = { left: RevisionId; right: RevisionId | 'workingCopy' }

/** The jj diff ranges skepsis understands. Anything else is `opaque`: run as
 *  given, with no snapshot and so no hunk expansion. */
export type JjRange =
  | { kind: 'fromTo'; from: string; to: string }
  /** `jj interdiff`: how the change in `to` differs from the change in `from` */
  | { kind: 'interdiff'; from: string; to: string }
  | { kind: 'range'; left: string; right: string }
  /** `jj diff -r R`, R's own change: R-..R */
  | { kind: 'single'; rev: string }
  | { kind: 'opaque'; args: string[] }

export type GitRange =
  /** The working tree against the merge base of `with` and HEAD */
  | { kind: 'mergeBase'; with: string }
  | { kind: 'fromTo'; from: string; to: { rev: string } | 'workingCopy' }
  | { kind: 'opaque'; args: string[] }

/** What the CLI flags asked for. Revs stay symbolic and are resolved again
 *  on every request (see core/diffSource.ts), so a moved branch or a rebase
 *  shows up without restarting. */
export type DiffSpec = ({ vcs: 'jj'; range: JjRange } | { vcs: 'git'; range: GitRange }) & {
  files: string[]
  /** Whether the diff ends at the working copy, which review comments need */
  toWorkingCopy: boolean
  /** The user-facing args, for the command shown in the UI and log */
  displayArgs: string[]
}

/** A patch the caller supplies, shown in place of running jj or git. `vcs`
 *  is null to tell it apart from DiffSpec. */
export interface PatchSource {
  vcs: null
  /** The patch as it is now. Called for each run of the diff, so polling
   *  picks up a patch that changes */
  read: () => string | Promise<string>
  /** Set when `read` gives the same text every time, as for stdin, so there
   *  is nothing to refresh or poll for */
  once?: boolean
  /** Shown where the diff command is shown, and sent as `diff.command` */
  label: string
}

/** What the page or the TUI shows: a jj or git diff, or a patch */
export type DiffSource = DiffSpec | PatchSource

// --- Comments for --send ---

/** Consecutive lines of one side of a file, from line `lines[0]` to `lines[1]` */
export interface CodeRun {
  lines: [number, number]
  text: string
}

/** Contiguous run of removed and added lines, with each side's [first, last]
 *  line numbers (null when empty, such as a pure addition) and a unified
 *  diff. */
export interface LineChange {
  deletions: [number, number] | null
  additions: [number, number] | null
  diff: string
}

/** Comment input produced by the web UI or the TUI for --send. core/send.ts
 *  adds the diff metadata when building the full payload. */
export interface SendInput {
  file: string | null
  side: 'additions' | 'deletions' | null
  /** 1-based and inclusive, in `side`'s numbering */
  lines: [number, number] | null
  /** Set when the comment is on selected text rather than whole lines: where
   *  the text starts in line `lines[0]` and ends (exclusive) in `lines[1]`,
   *  0-based, in UTF-16 code units */
  columns: [number, number] | null
  /** The selected text at `columns`, for the page to show on the sent
   *  comment. Not part of what --send delivers. */
  quote?: string
  /** An excerpt of `side`: the lines commented on and a little around them,
   *  as runs of consecutive lines. More than one where the diff hid lines in
   *  between. */
  code: CodeRun[] | null
  /** Changes overlapping the commented lines on `side`. Each diff holds the
   *  full change, or up to 12 lines per side starting two lines before the
   *  first commented line (with `…` for omitted lines). Null for context-only
   *  selections. */
  changes: LineChange[] | null
  /** The blob ID of `side`'s version of the file as the page showed it, the
   *  version `lines` number. Null where the diff has none, such as an added
   *  file's old side or a pure rename. */
  blob: string | null
  text: string
}

// --- Response types (checked via satisfies on the server) ---

export type ViewedMap = Record<string, string>
export type FileHashes = Record<string, string>

export interface DiffResponse {
  patch: string
  revset: string
  /** The name of the directory skepsis runs in, for the page title */
  repo: string
  /** The absolute path of that directory */
  cwd: string
  /** What produced the patch, which decides how the page explains what it
   *  doesn't offer: an interdiff or a patch has no inline comments or hunk
   *  expansion */
  source: 'jj' | 'git' | 'interdiff' | 'patch'
  commentsEnabled: boolean
  /** The revisions this patch was diffed between, for /api/file-contents to
   *  serve full file contents for hunk expansion. Null when the range has no
   *  single pair of endpoints, which disables expansion. */
  snapshot: Snapshot | null
  fileHashes: FileHashes
  /** Hash of `patch`, compared against /api/diff-hash to notice changes. */
  patchHash: string
  /** Whether the page should poll /api/diff-hash (off with --no-poll). */
  poll: boolean
  /** Null when the comment box can't send. With `replies` (--replies), the
   *  agent can answer in the page, so there are replies to poll for. */
  send: { replies: boolean } | null
  /** Tab width in columns, from --tab-size or SKEPSIS_TAB_SIZE */
  tabSize: number
  viewed: ViewedMap
  /** Per-file comment syntax, shown in the comment form. An empty prefix
   *  means the format has no comment syntax (e.g. plain text); null means the
   *  file type wasn't recognized. Both get bare review tags on insert.
   *  Sections mean it depends on the line. Always empty when comments are
   *  disabled. */
  commentSyntaxes: Record<string, FileCommentSyntax>
  /** Files the page starts collapsed (see core/generated.ts) */
  generated: string[]
  error?: string
}

/** Full file contents at each diff endpoint. A side is `null` when the file
 *  does not exist there (added → old null; deleted → new null) or could not be
 *  read (treated as non-expandable by the client). */
export interface FileContentsResponse {
  oldContents: string | null
  newContents: string | null
}

export interface ErrorResponse {
  error: string
}

export interface OkResponse {
  ok: true
}

export interface DiffHashResponse {
  hash: string
}
