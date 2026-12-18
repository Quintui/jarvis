/**
 * Connects Kristian's Google Calendar, Gmail and GitHub to Composio. Run once:
 *
 *   pnpm composio:connect
 *
 * It prints one sign-in link per app and waits until each one is connected.
 */
import { Composio } from '@composio/core'
import { COMPOSIO_USER_ID, TOOLKITS } from '../src/mastra/tools/composio'

const composio = new Composio()

for (const toolkit of TOOLKITS) {
  const request = await composio.toolkits.authorize(COMPOSIO_USER_ID, toolkit)
  console.log(`\n${toolkit}: open this link and sign in\n${request.redirectUrl}`)
  await request.waitForConnection()
  console.log(`${toolkit}: connected`)
}
