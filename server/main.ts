/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, you can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright Oxide Computer Company
 */

import { serve } from '@hono/node-server'
import { buildApp } from './app.ts'
import type { BuildOptions } from './app.ts'
import { displayCommand } from '../core/displayCommand.ts'
import { runSend } from '../core/send.ts'
import type { SendPayload } from '../core/send.ts'

/** What Send runs, and whether the agent at the other end can answer */
export interface SendTarget {
  command: string
  /** With --replies: `skepsis` is how to run this skepsis, e.g.
   *  [node, /path/to/cli.js], for the reply command each comment carries */
  replies: { skepsis: readonly string[] } | null
}

/** The CLI's server: the app on its own port, with the guard on */
export async function startServer(
  opts: Omit<BuildOptions, 'guard' | 'send' | 'replies'> & {
    port?: number
    hostname?: string
    /** Unset, /api/send and the thread routes don't exist. */
    send?: SendTarget | string | null
    /** Overrides runSend's timeout, for tests */
    sendTimeoutMs?: number
  },
): Promise<{ port: number; token: string; close: () => void }> {
  const { port = 0, hostname = 'localhost', cwd, sendTimeoutMs } = opts
  const target: SendTarget | null =
    typeof opts.send === 'string'
      ? { command: opts.send, replies: null }
      : (opts.send ?? null)
  // Known once listening; for SKEPSIS_URL and the reply command.
  let serverUrl = ''
  const send = target
    ? (payload: SendPayload) => {
        const env = { SKEPSIS_URL: serverUrl, SKEPSIS_ROOT: cwd }
        return runSend(target.command, payload, { cwd, env, timeoutMs: sendTimeoutMs })
      }
    : null
  const replies = target?.replies
    ? { skepsis: target.replies.skepsis, serverUrl: () => serverUrl }
    : null
  const app = await buildApp({ ...opts, send, replies })
  const token = app.token!

  return new Promise((resolve, reject) => {
    const server = serve({ fetch: app.fetch, port, hostname }, (info) => {
      const assignedPort = typeof info === 'string' ? port : info.port
      // An IPv6 literal needs brackets in a URL, or the reply command and
      // SKEPSIS_URL point nowhere.
      const host = hostname.includes(':') ? `[${hostname}]` : hostname
      serverUrl = `http://${host}:${assignedPort}`
      console.info(
        `skepsis on ${serverUrl}/#token=${token} (${displayCommand(opts.diffSource)})`,
      )
      resolve({ port: assignedPort, token, close: () => server.close() })
    })
    server.on('error', reject)
  })
}
