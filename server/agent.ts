/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, you can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright Oxide Computer Company
 */

// --agent-session: send comments to the coding agent session skepsis runs
// in. The harness tells the commands it runs how to reach the session
// through the environment, so skepsis has to be started by the agent.

import { createConnection } from 'node:net'
import { runProcess } from '../core/send.ts'
import type { RunOptions, SendResult } from '../core/send.ts'

export type SocketPath = string & { readonly __brand: 'SocketPath' }
export type CodexThreadId = string & { readonly __brand: 'CodexThreadId' }
export type AntigravityConversationId = string & {
  readonly __brand: 'AntigravityConversationId'
}

export type AgentSession =
  | { kind: 'claudeCode'; socket: SocketPath }
  | { kind: 'codex'; thread: CodexThreadId }
  | { kind: 'antigravity'; conversation: AntigravityConversationId }

export type DetectError = { kind: 'noSession' } | { kind: 'ambiguous'; vars: string[] }

export const CLAUDE_CODE_SOCKET_VAR = 'CLAUDE_CODE_MESSAGING_SOCKET'
export const CODEX_THREAD_VAR = 'CODEX_THREAD_ID'
export const ANTIGRAVITY_CONVERSATION_VAR = 'ANTIGRAVITY_CONVERSATION_ID'

/** The session `env` points at. More than one set means one agent runs inside
 *  another, and the environment can't say which one started skepsis. */
export function detectAgent(
  env: Record<string, string | undefined>,
): AgentSession | DetectError {
  const found: { session: AgentSession; envVar: string }[] = []
  const socket = env[CLAUDE_CODE_SOCKET_VAR] || null
  if (socket)
    found.push({
      session: { kind: 'claudeCode', socket: socket as SocketPath },
      envVar: CLAUDE_CODE_SOCKET_VAR,
    })
  const thread = env[CODEX_THREAD_VAR] || null
  if (thread)
    found.push({
      session: { kind: 'codex', thread: thread as CodexThreadId },
      envVar: CODEX_THREAD_VAR,
    })
  const conversation = env[ANTIGRAVITY_CONVERSATION_VAR] || null
  if (conversation)
    found.push({
      session: {
        kind: 'antigravity',
        conversation: conversation as AntigravityConversationId,
      },
      envVar: ANTIGRAVITY_CONVERSATION_VAR,
    })
  if (found.length === 0) return { kind: 'noSession' }
  if (found.length > 1) return { kind: 'ambiguous', vars: found.map((f) => f.envVar) }
  return found[0]!.session
}

export function agentName(session: AgentSession): string {
  switch (session.kind) {
    case 'claudeCode':
      return 'Claude Code'
    case 'codex':
      return 'Codex'
    case 'antigravity':
      return 'Antigravity'
  }
}

const TIMEOUT_MS = 10_000

export function sendToAgent(
  session: AgentSession,
  prompt: string,
  opts: RunOptions,
): Promise<SendResult> {
  switch (session.kind) {
    case 'claudeCode':
      return sendToClaudeCode(session.socket, prompt, opts.timeoutMs ?? TIMEOUT_MS)
    case 'codex':
      return runProcess(
        ['codex', 'queue', '--thread', session.thread, '--message', prompt],
        '',
        'codex queue',
        opts,
      )
    case 'antigravity':
      return runProcess(
        ['agentapi', 'send-message', '--', session.conversation, prompt],
        '',
        'agentapi send-message',
        opts,
      )
  }
}

/** Write the prompt to the session's socket as a user message. Delivered
 *  means flushed to the socket: the session doesn't answer on it. */
function sendToClaudeCode(
  socket: SocketPath,
  prompt: string,
  timeoutMs: number,
): Promise<SendResult> {
  const message = { type: 'user', message: { role: 'user', content: prompt } }
  return new Promise((resolve) => {
    const conn = createConnection(socket)
    const timer = setTimeout(() => {
      conn.destroy()
      resolve({
        ok: false,
        error: `Claude Code didn't take the comment within ${timeoutMs / 1000} s`,
      })
    }, timeoutMs)
    conn.on('error', (err) => {
      clearTimeout(timer)
      resolve({
        ok: false,
        error: `Can't reach the Claude Code session at ${socket}: ${err.message}`,
      })
    })
    conn.end(JSON.stringify(message) + '\n', () => {
      clearTimeout(timer)
      conn.destroy()
      resolve({ ok: true, output: '' })
    })
  })
}
