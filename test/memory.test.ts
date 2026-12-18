/**
 * The core promise: a text and a call from the same number share one memory.
 * This runs the real Memory config against a real database file, without an LLM.
 */
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.OWNER_PHONE = '+37120000000'
process.env.VOICE_WORKER = '1' // load the agents without the iMessage listener
process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), 'jarvis-test-')), 'jarvis.db')}`

const { mastra } = await import('../src/mastra/index')
const { OWNER_PHONE, textThreadId } = await import('../src/mastra/phone')

const memory = (await mastra.getAgent('jarvis').getMemory())!
const textThread = textThreadId(OWNER_PHONE)
const callThread = 'call-_+37120000000_AbCdEf' // how LiveKit names the room of an incoming call

test('a fact saved while texting is there on the next call', async () => {
  await memory.createThread({ threadId: textThread, resourceId: OWNER_PHONE })
  await memory.createThread({ threadId: callThread, resourceId: OWNER_PHONE })

  await memory.updateWorkingMemory({
    threadId: textThread,
    resourceId: OWNER_PHONE,
    workingMemory: '# Notes on this person\n- Facts worth remembering: flight to Lisbon on Friday at 18:40',
  })

  const onTheCall = await memory.getWorkingMemory({ threadId: callThread, resourceId: OWNER_PHONE })
  assert.match(onTheCall ?? '', /Lisbon on Friday at 18:40/)
})

test('a stranger does not see it', async () => {
  const stranger = '+14155550123'
  await memory.createThread({ threadId: 'call-_+14155550123_XyZ', resourceId: stranger })

  const forStranger = await memory.getWorkingMemory({ threadId: 'call-_+14155550123_XyZ', resourceId: stranger })
  assert.doesNotMatch(forStranger ?? '', /Lisbon/)
})

test('the secretary shares that memory but has none of the private tools', async () => {
  const jarvis = Object.keys(await mastra.getAgent('jarvis').listTools())
  const secretary = Object.keys(await mastra.getAgent('secretary').listTools())

  assert.deepEqual(secretary.sort(), ['endCall', 'takeMessage'])
  assert.ok(jarvis.includes('textSir') && jarvis.includes('callWhenBuildFinishes') && jarvis.includes('endCall'))
  assert.equal(await mastra.getAgent('secretary').getMemory(), memory)
})

test('the voice worker does not run workflows or listen for texts', () => {
  assert.deepEqual(Object.keys(mastra.listWorkflows()), [])
  assert.equal(mastra.getAgent('jarvis').getChannels(), null)
})
