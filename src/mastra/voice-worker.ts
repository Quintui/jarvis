import { fileURLToPath } from 'node:url'
import { voice, type JobContext } from '@livekit/agents'
import { createLiveKitWorker, runLiveKitWorker } from '@mastra/livekit/worker'
import { IN_VOICE_WORKER } from './env'
import { mastra } from './index'
import { isOwner, normalizePhone, strangerModeOn } from './phone'

if (!IN_VOICE_WORKER) throw new Error('Start the voice worker with `pnpm voice`.')

// Calls where Kristian's own number plays a stranger (stranger mode, see phone.ts).
const posingAsStranger = new WeakSet<JobContext>()

/**
 * The phone number on the other end of the line, in E.164.
 *
 * LiveKit puts it on the SIP participant as `sip.phoneNumber`: the caller's
 * number on an incoming call, the dialled number on an outgoing one.
 */
function phoneOf(ctx: JobContext): string {
  if (posingAsStranger.has(ctx)) return '' // answered like a call from a hidden number
  const phone = [...ctx.room.remoteParticipants.values()].find(p => p.attributes['sip.phoneNumber'])
  return normalizePhone(phone?.attributes['sip.phoneNumber'])
}

// "One moment, sir" while a tool runs, so the line is never silent.
let lastFiller = 0
function toolFeedback({ toolName }: { toolName: string }) {
  if (toolName === 'endCall' || toolName === 'updateWorkingMemory') return
  if (Date.now() - lastFiller < 8_000) return // one filler per pause is enough
  lastFiller = Date.now()

  if (toolName.startsWith('GITHUB')) return 'One moment, sir, checking the logs.'
  if (toolName.startsWith('GOOGLECALENDAR')) return 'One moment, sir, consulting your calendar.'
  if (toolName.startsWith('GMAIL')) return 'One moment, sir, going through your inbox.'
  return 'One moment, sir.'
}

export default createLiveKitWorker({
  mastra,

  // Who is on the line? Kristian gets Jarvis. Everyone else gets the secretary.
  agent: async ({ ctx, metadata }) => {
    await ctx.connect()
    await ctx.waitForParticipant()

    // Stranger mode only changes calls that come in. A call Jarvis places is always for sir.
    const incoming = typeof metadata.requestContext?.opening !== 'string'
    if (incoming && isOwner(phoneOf(ctx)) && strangerModeOn()) {
      posingAsStranger.add(ctx)
      console.log('[voice] stranger mode: answering sir as an unknown caller')
    }
    return isOwner(phoneOf(ctx)) ? 'jarvis' : 'secretary'
  },

  // The shared memory: the phone number is the resourceId, exactly like on
  // iMessage (see agents/jarvis.ts). Each call is its own thread.
  memory: ({ ctx, roomName }) => ({ thread: roomName, resource: phoneOf(ctx) || roomName }),

  // Speech runs on LiveKit Inference, so there are no extra API keys.
  stt: 'deepgram/nova-3',
  tts: 'deepgram/aura-2:draco', // a stock British voice
  turnDetection: 'multilingual',

  // How long Jarvis waits to be sure sir has finished speaking, in milliseconds.
  // The defaults are 500 and 3000. Shorter feels quicker, but he may cut in on a pause.
  turnHandling: { endpointing: { minDelay: 300, maxDelay: 1500 } },

  toolFeedback,

  // One log line per turn: how long sir waited, and what the time went on.
  onTurnMetrics: metrics => console.log('[voice turn]', JSON.stringify(metrics)),

  // If the caller spoke and no finished sentence arrives within 2.5 seconds, say so (see below).
  sessionOptions: { transcriptionTimeout: 2500 },

  // The safety net for a deaf line. Speech-to-text sometimes goes quiet in the middle of a
  // sentence, and Jarvis only answers a finished sentence, so the caller would hear nothing.
  // When that happens: restart speech-to-text and ask the caller to repeat.
  onSessionStart: ({ session, ctx }) => {
    const sir = isOwner(phoneOf(ctx)) ? ', sir' : ''
    let quiet: NodeJS.Timeout | undefined
    let lastRecovery = 0

    const recover = (why: string) => {
      clearTimeout(quiet)
      // Only when Jarvis is silent and waiting. Never on top of his own voice or a running tool.
      const waiting = session.agentState === 'listening'
      console.log('[voice deaf]', why, waiting ? '' : `(ignored, Jarvis is ${session.agentState})`)
      if (!waiting || Date.now() - lastRecovery < 6_000) return
      lastRecovery = Date.now()
      session.clearUserTurn() // drops the half-heard words and restarts speech-to-text
      session.say(`I beg your pardon${sir}. I didn't catch that. Could you say it again?`)
    }

    // What speech-to-text hears, as it hears it. A finished sentence is "final".
    session.on(voice.AgentSessionEventTypes.UserInputTranscribed, ev => {
      console.log('[voice heard]', ev.isFinal ? 'final' : 'partial', JSON.stringify(ev.transcript))
      clearTimeout(quiet)
      // Partial words keep coming while someone talks. Four seconds with nothing after one is a stall.
      if (!ev.isFinal) quiet = setTimeout(() => recover('partial words, then nothing for 4 seconds'), 4_000)
    })

    // Whether the line hears a voice at all: "speaking" and back to "listening".
    session.on(voice.AgentSessionEventTypes.UserStateChanged, ev => console.log('[voice caller]', ev.newState))

    // A cough is short. Only a real stretch of speech with no sentence counts.
    session.on(voice.AgentSessionEventTypes.UserTranscriptionTimeout, ev => {
      if (ev.speechDuration >= 700) recover(`heard ${Math.round(ev.speechDuration)} ms of speech, got no sentence`)
      else console.log('[voice deaf]', `ignored ${Math.round(ev.speechDuration)} ms of sound with no words`)
    })
    session.on(voice.AgentSessionEventTypes.Error, ev => console.log('[voice error]', String(ev.error)))
    session.on(voice.AgentSessionEventTypes.Close, () => clearTimeout(quiet))
  },

  configuration: {
    greeting: {
      text: ({ ctx, metadata }) => {
        // Jarvis is the one calling: open with the line the call was placed with.
        const opening = metadata.requestContext?.opening
        if (typeof opening === 'string') return opening

        return isOwner(phoneOf(ctx))
          ? 'At your service, sir.'
          : "Good day. This is Jarvis, Kristian's AI assistant. Kristian can't come to the phone right now. May I ask who is calling?"
      },
    },
    // Lets Jarvis hang up: the agent calls the endCall tool, the worker ends the call.
    endCall: {},
  },
})

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runLiveKitWorker({
    entry: import.meta.url,
    agentName: 'mastra-voice', // must match the dispatch rule in LiveKit
    serverOptions: { numIdleProcesses: 1 }, // one process kept warm, so Jarvis picks up at once
  })
}
