/**
 * Jarvis runs as two processes that load the same code:
 *
 *   pnpm dev    the Mastra server: iMessage, tools, workflows, schedules
 *   pnpm voice  the LiveKit voice worker: answers and places phone calls
 *
 * `pnpm voice` sets VOICE_WORKER=1, so the code can tell where it runs.
 */
export const IN_VOICE_WORKER = process.env.VOICE_WORKER === '1'

/**
 * The Mastra server's port. Not Mastra's default (4111), so Jarvis never
 * collides with another Mastra project running on the same machine.
 */
export const PORT = 4747

/** Where the voice worker reaches the Mastra server. */
export const MASTRA_URL = process.env.MASTRA_URL ?? `http://localhost:${PORT}`

/** The GitHub repo Jarvis looks after, as "owner/name". */
export const DEMO_REPO = process.env.DEMO_REPO ?? ''

/**
 * Both processes must open the same database, so this has to be an absolute
 * path (file:/Users/...) or a remote libSQL URL. A relative path would point
 * at two different files.
 */
export const DATABASE_URL = process.env.DATABASE_URL ?? ''
if (!/^(file:\/|libsql:|https?:)/.test(DATABASE_URL)) {
  throw new Error('Set DATABASE_URL in .env to an absolute path, like file:/Users/you/jarvis/jarvis.db')
}
