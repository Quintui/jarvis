import { dispatchVoiceSession } from '@mastra/livekit'
import { SipClient } from 'livekit-server-sdk'
import { OWNER_PHONE } from './phone'

/**
 * Jarvis calls Kristian.
 *
 * LiveKit dials out through the Photon trunk (sip.photon.codes:5061), so the
 * caller ID is the same Photon number Kristian texts.
 */
export async function callSir(call: { opening: string; reason: string }) {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_SIP_OUTBOUND_TRUNK_ID } = process.env
  if (!LIVEKIT_URL || !LIVEKIT_SIP_OUTBOUND_TRUNK_ID || !OWNER_PHONE) {
    throw new Error('Jarvis cannot call: set LIVEKIT_URL, LIVEKIT_SIP_OUTBOUND_TRUNK_ID and OWNER_PHONE in .env.')
  }

  const sip = new SipClient(LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
  const roomName = `jarvis-calls-sir-${Date.now()}`

  // 1. Ring the phone. This resolves when the call is answered.
  await sip.createSipParticipant(LIVEKIT_SIP_OUTBOUND_TRUNK_ID, OWNER_PHONE, roomName, {
    participantIdentity: 'sir',
    waitUntilAnswered: true,
    ringingTimeout: 30,
    timeout: 45,
  })

  // 2. Send Jarvis into the room. `opening` is the first line Jarvis says, `reason` is why Jarvis calls.
  await dispatchVoiceSession({
    roomName,
    metadata: { agentId: 'jarvis', resourceId: OWNER_PHONE, requestContext: call },
  })

  return { roomName }
}
