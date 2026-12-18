import { Mastra } from '@mastra/core/mastra'
import { LibSQLStore } from '@mastra/libsql'
import { jarvis } from './agents/jarvis'
import { secretary } from './agents/secretary'
import { DATABASE_URL, IN_VOICE_WORKER, PORT } from './env'
import { callSirWorkflow, callWhenBuildFinishes, morningBrief, textSir } from './workflows'

export const mastra = new Mastra({
  agents: { jarvis, secretary },

  // Background work and the 8am schedule belong to the Mastra server.
  // The voice worker loads this file too, and must not run them a second time.
  workflows: IN_VOICE_WORKER ? {} : { textSir, callSir: callSirWorkflow, morningBrief, callWhenBuildFinishes },

  // One database for both processes: this is where the shared memory lives.
  storage: new LibSQLStore({ id: 'jarvis', url: DATABASE_URL }),

  server: { port: PORT },
})
