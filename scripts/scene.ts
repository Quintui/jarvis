/**
 * Triggers the scenes where Jarvis makes the first move. The Mastra server
 * (`pnpm dev`) and the voice worker (`pnpm voice`) must be running.
 *
 *   pnpm scene cold-open       Jarvis calls: "Sir, this morning's deploy failed."
 *   pnpm scene morning-brief   the 8am call, right now
 *   pnpm scene build           Jarvis calls when the next build finishes
 *   pnpm scene text "…"        Jarvis does a job and texts the result
 *
 * And one switch, for filming the secretary with a single phone:
 *
 *   pnpm scene stranger        for 10 minutes, a call from your own number gets the secretary
 *   pnpm scene stranger off    back to normal now
 */
import { MastraClient } from '@mastra/client-js'
import { DEMO_REPO, MASTRA_URL } from '../src/mastra/env'
import { setStrangerMode } from '../src/mastra/phone'
import { morningBriefCall } from '../src/mastra/workflows'

const [scene, ...rest] = process.argv.slice(2)

if (scene === 'stranger') {
  const minutes = rest[0] === 'off' ? 0 : 10
  setStrangerMode(minutes)
  console.log(
    minutes
      ? `Stranger mode is on for ${minutes} minutes: a call from your own number gets the secretary.`
      : 'Stranger mode is off.',
  )
  process.exit(0)
}

const scenes: Record<string, { workflow: string; inputData: Record<string, unknown> }> = {
  'cold-open': {
    workflow: 'callSir',
    inputData: {
      opening: "Sir, this morning's deploy failed. Want me to take a look?",
      reason:
        `The latest "Deploy" run of ${DEMO_REPO} on GitHub Actions failed. ` +
        'If sir says yes: say you will text the fix shortly, hand the whole job to textSir ' +
        '(find the failed run, read the logs, fix the bug on a new branch, open a pull request, text the PR link), ' +
        'then say goodbye and end the call. Do not investigate while sir is on the line.',
    },
  },
  'morning-brief': { workflow: 'morningBrief', inputData: morningBriefCall },
  build: { workflow: 'callWhenBuildFinishes', inputData: { repo: DEMO_REPO } },
  text: { workflow: 'textSir', inputData: { task: rest.join(' ') } },
}

const chosen = scenes[scene ?? '']
if (!chosen) {
  console.error(`Usage: pnpm scene <${Object.keys(scenes).join(' | ')} | stranger [off]>`)
  process.exit(1)
}

const run = await new MastraClient({ baseUrl: MASTRA_URL }).getWorkflow(chosen.workflow).createRun()
await run.start({ inputData: chosen.inputData })
console.log(`Started "${scene}" (workflow ${chosen.workflow}, run ${run.runId}).`)
