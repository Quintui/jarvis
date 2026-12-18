import { Composio } from '@composio/core'
import { MastraProvider } from '@composio/mastra'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod'

/**
 * Calendar, email and GitHub, through Composio.
 *
 * A short, fixed list keeps the prompt small and the calls fast.
 * Connect the three accounts once with `pnpm composio:connect`.
 */
const TOOLS = [
  // Calendar
  'GOOGLECALENDAR_EVENTS_LIST',
  'GOOGLECALENDAR_FIND_FREE_SLOTS',
  'GOOGLECALENDAR_CREATE_EVENT',
  // Email
  'GMAIL_FETCH_EMAILS',
  'GMAIL_CREATE_EMAIL_DRAFT',
  'GMAIL_SEND_EMAIL',
  // GitHub: find out why a deploy failed
  'GITHUB_LIST_WORKFLOW_RUNS_FOR_A_REPOSITORY',
  'GITHUB_LIST_JOBS_FOR_A_WORKFLOW_RUN',
  'GITHUB_DOWNLOAD_JOB_LOGS_FOR_A_WORKFLOW_RUN',
  'GITHUB_GET_A_COMMIT',
  'GITHUB_GET_REPOSITORY_CONTENT',
  // GitHub: fix it
  'GITHUB_CREATE_A_REFERENCE',
  'GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS',
  'GITHUB_CREATE_A_PULL_REQUEST',
  'GITHUB_LIST_PULL_REQUESTS',
  'GITHUB_MERGE_A_PULL_REQUEST',
]

export const COMPOSIO_USER_ID = process.env.COMPOSIO_USER_ID ?? 'owner'

/**
 * One inbox of newsletters can come back as millions of characters, more than the
 * model can read at all. So every answer is cut to size before the model sees it.
 */
const MAX_ANSWER = 80_000 // characters in one whole answer, about 20,000 tokens

function cutToSize(slug: string, answer: unknown): unknown {
  // One field: an email body is cut harder than a log or a file.
  const maxField = slug.startsWith('GMAIL') ? 3_000 : 20_000

  const shorten = (value: unknown): unknown => {
    if (typeof value === 'string') {
      if (value.length <= maxField) return value
      // Keep the start and the end: a log fails on its last lines.
      const head = value.slice(0, maxField / 2)
      const tail = value.slice(-maxField / 2)
      return `${head}\n…[${value.length - maxField} characters cut]…\n${tail}`
    }
    if (Array.isArray(value)) return value.map(shorten)
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, shorten(field)]))
    }
    return value
  }

  const before = JSON.stringify(answer)?.length ?? 0
  if (before <= maxField) return answer

  const short = shorten(answer)
  const json = JSON.stringify(short)
  if (json.length < before) console.log(`[jarvis] ${slug} answered ${before} characters, cut to ${Math.min(json.length, MAX_ANSWER)}`)
  if (json.length <= MAX_ANSWER) return short

  return {
    cut: `The answer was too long, so only its first ${MAX_ANSWER} characters are here. Ask for less: fewer results or a shorter time range.`,
    data: json.slice(0, MAX_ANSWER),
  }
}

async function loadTools() {
  if (!process.env.COMPOSIO_API_KEY) {
    console.warn('[jarvis] COMPOSIO_API_KEY is not set: no calendar, email or GitHub tools.')
    return {}
  }
  try {
    const composio = new Composio({ provider: new MastraProvider() })
    const tools = await composio.tools.get(COMPOSIO_USER_ID, { tools: TOOLS })

    const missing = TOOLS.filter(slug => !(slug in tools))
    if (missing.length) console.warn(`[jarvis] Composio does not know these tools: ${missing.join(', ')}`)

    // Keep every answer small enough for the model to read.
    for (const [slug, tool] of Object.entries(tools)) {
      const run = tool.execute
      if (!run) continue
      tool.execute = (async (...args: Parameters<typeof run>) =>
        cutToSize(slug, await run.apply(tool, args))) as typeof run
    }
    return tools
  } catch (error) {
    console.warn('[jarvis] Could not load Composio tools:', error)
    return {}
  }
}

export const TOOLKITS = ['googlecalendar', 'gmail', 'github']

/** Lets Jarvis fix his own access: he texts sir a sign-in link for each account that is not connected. */
const connectionLinks = createTool({
  id: 'connectionLinks',
  description:
    'Get sign-in links for the accounts that are not connected (Google Calendar, Gmail, GitHub). ' +
    'Use it when a tool fails with "No connected account", or when sir asks to connect an account.',
  inputSchema: z.object({}),
  execute: async () => {
    const composio = new Composio()
    const accounts = await composio.connectedAccounts.list({ userIds: [COMPOSIO_USER_ID], statuses: ['ACTIVE'] })
    const connected = accounts.items.map(account => account.toolkit.slug)

    const links: Record<string, string> = {}
    for (const toolkit of TOOLKITS.filter(toolkit => !connected.includes(toolkit))) {
      const request = await composio.toolkits.authorize(COMPOSIO_USER_ID, toolkit)
      if (request.redirectUrl) links[toolkit] = request.redirectUrl
    }
    return { connected, links, note: 'Send every link to sir by text, exactly as written. They expire after a few minutes.' }
  },
})

export const composioTools = { ...(await loadTools()), connectionLinks }
