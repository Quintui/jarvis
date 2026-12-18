import { createStep, createWorkflow } from '@mastra/core/workflows'
import { z } from 'zod'
import { callSir } from './call'
import { OWNER_PHONE, textThreadId } from './phone'

/**
 * Everything Jarvis starts on its own runs here, on the Mastra server:
 * texting Kristian, calling Kristian, and the 8am morning brief.
 */

// ── Jarvis texts Kristian ────────────────────────────────────────────────────
// Runs Jarvis on Kristian's iMessage thread. Mastra posts the reply into that
// chat, because the thread is linked to it.

const textInput = z.object({
  task: z.string(),
  // True when the task quotes a stranger (a message taken on the phone).
  untrusted: z.boolean().optional(),
})

const text = createStep({
  id: 'text',
  inputSchema: textInput,
  outputSchema: z.object({ text: z.string() }),
  execute: async ({ inputData, mastra }) => {
    const jarvis = mastra.getAgent('jarvis')
    const thread = textThreadId(OWNER_PHONE)

    const memory = await jarvis.getMemory()
    const chat = await memory?.getThreadById({ threadId: thread })
    if (!chat?.metadata?.channel_externalThreadId) {
      throw new Error(`No iMessage chat with ${OWNER_PHONE} yet. Text Jarvis once from that number first.`)
    }

    // A stranger's words never get near Jarvis's tools: this run can only write a text.
    // Without that last line Jarvis looks for a tool to "text sir" with, finds none and writes nothing.
    const job = inputData.untrusted
      ? `${inputData.task}\nYou have no tools in this run. Your reply is the text message: write it now, exactly as sir should read it.`
      : inputData.task

    const reply = await jarvis.generate(`[From your phone call] ${job}`, {
      memory: { thread, resource: OWNER_PHONE },
      toolChoice: inputData.untrusted ? 'none' : 'auto',
    })
    // An empty reply sends nothing. Fail loudly, so it shows in the logs instead of passing as a success.
    if (!reply.text.trim()) throw new Error('Jarvis wrote an empty text, so nothing was sent to sir.')
    return { text: reply.text }
  },
})

export const textSir = createWorkflow({
  id: 'textSir',
  description: 'Jarvis does a job in the background and texts Kristian the result.',
  inputSchema: textInput,
  outputSchema: z.object({ text: z.string() }),
})
  .then(text)
  .commit()

// ── Jarvis calls Kristian ────────────────────────────────────────────────────

const callInput = z.object({
  opening: z.string().describe('The first thing Jarvis says when Kristian picks up.'),
  reason: z.string().describe('Why Jarvis is calling, and what to do next.'),
})

const call = createStep({
  id: 'call',
  inputSchema: callInput,
  outputSchema: z.object({ roomName: z.string() }),
  execute: async ({ inputData }) => callSir(inputData),
})

export const callSirWorkflow = createWorkflow({
  id: 'callSir',
  description: 'Jarvis phones Kristian.',
  inputSchema: callInput,
  outputSchema: z.object({ roomName: z.string() }),
})
  .then(call)
  .commit()

/** What Jarvis says and does on the morning call. */
export const morningBriefCall = {
  opening: 'Good morning, sir. Shall I run through your day?',
  reason:
    'The daily morning brief. If sir agrees, give sir the three things that matter most, in under thirty seconds.',
}

// Jarvis does his reading before he dials, so he can answer the moment sir says yes.
const prepareBrief = createStep({
  id: 'prepare-brief',
  inputSchema: callInput,
  outputSchema: callInput,
  execute: async ({ inputData, mastra }) => {
    const notes = await mastra.getAgent('jarvis').generate(
      "Prepare the notes for sir's morning brief. Check today's calendar, the unread email from the last day " +
        'and the latest deploy. Reply with the facts only, as short notes. Do not send anything to anyone.',
    )
    return {
      ...inputData,
      reason: `${inputData.reason}\nYou looked everything up before you dialled. Your notes:\n${notes.text}`,
    }
  },
})

export const morningBrief = createWorkflow({
  id: 'morningBrief',
  description: 'Every morning at 8, Jarvis phones Kristian with the plan for the day.',
  inputSchema: callInput,
  outputSchema: z.object({ roomName: z.string() }),
  schedule: {
    cron: '0 8 * * *',
    timezone: 'Europe/Riga',
    inputData: morningBriefCall,
  },
})
  .then(prepareBrief)
  .then(call)
  .commit()

// ── "Call me when the build finishes" ────────────────────────────────────────

type Build = { status: string; conclusion: string | null; updated_at: string; name: string; html_url: string }

async function latestBuild(repo: string): Promise<Build | undefined> {
  const response = await fetch(`https://api.github.com/repos/${repo}/actions/runs?per_page=1`, {
    headers: {
      accept: 'application/vnd.github+json',
      // Public repos need no token. Set GITHUB_TOKEN for a private one.
      ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
    },
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${repo}`)
  const { workflow_runs } = (await response.json()) as { workflow_runs: Build[] }
  return workflow_runs[0]
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const waitForBuild = createStep({
  id: 'wait-for-build',
  inputSchema: z.object({ repo: z.string() }),
  outputSchema: callInput,
  execute: async ({ inputData: { repo } }) => {
    const startedWatching = Date.now()
    const giveUp = startedWatching + 10 * 60_000

    // Wait for a build that finishes after we started watching.
    while (Date.now() < giveUp) {
      const build = await latestBuild(repo)
      if (build?.status === 'completed' && Date.parse(build.updated_at) > startedWatching) {
        const passed = build.conclusion === 'success'
        return {
          opening: passed
            ? 'Sir, the build has finished. Everything is green.'
            : 'Sir, the build has finished, and I am afraid it failed.',
          reason: `Sir asked for a call when the "${build.name}" build of ${repo} finished. It ended with: ${build.conclusion}. Run: ${build.html_url}`,
        }
      }
      await sleep(15_000)
    }
    throw new Error(`No build of ${repo} finished within 10 minutes.`)
  },
})

export const callWhenBuildFinishes = createWorkflow({
  id: 'callWhenBuildFinishes',
  description: 'Watches a GitHub Actions build and phones Kristian when it finishes.',
  inputSchema: z.object({ repo: z.string() }),
  outputSchema: z.object({ roomName: z.string() }),
})
  .then(waitForBuild)
  .then(call)
  .commit()
