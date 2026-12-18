/**
 * Connects the Photon number to LiveKit over SIP. Run once per direction:
 *
 *   pnpm livekit:setup inbound    calls to Jarvis    (inbound trunk + dispatch rule)
 *   pnpm livekit:setup outbound   calls from Jarvis  (outbound trunk to Photon)
 *
 * It does the same as the LiveKit dashboard steps in the README.
 */
import { randomBytes } from 'node:crypto'
import { SIPMediaEncryption, SIPTransport } from '@livekit/protocol'
import { RoomAgentDispatch, RoomConfiguration, SipClient } from 'livekit-server-sdk'

const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, PHOTON_NUMBER } = process.env
if (!LIVEKIT_URL || !PHOTON_NUMBER) throw new Error('Set LIVEKIT_URL and PHOTON_NUMBER in .env.')

const sip = new SipClient(LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
const direction = process.argv[2]

if (direction === 'inbound') {
  const existing = (await sip.listSipInboundTrunk()).find(trunk => trunk.numbers.includes(PHOTON_NUMBER))
  if (existing) throw new Error(`An inbound trunk for ${PHOTON_NUMBER} already exists: ${existing.sipTrunkId}`)

  // Photon signs in to this trunk with a username and password.
  // The same pair goes into Photon's Voice profile, under "Inbound calls".
  const authUsername = 'photon'
  const authPassword = randomBytes(18).toString('base64url')

  const trunk = await sip.createSipInboundTrunk('Photon inbound', [PHOTON_NUMBER], {
    authUsername,
    authPassword,
    mediaEncryption: SIPMediaEncryption.SIP_MEDIA_ENCRYPT_ALLOW,
  })

  // Every call gets its own room, and the voice worker is sent into it.
  // The agent name must match the one in src/mastra/voice-worker.ts.
  const rule = await sip.createSipDispatchRule(
    { type: 'individual', roomPrefix: 'call-' },
    {
      name: 'Jarvis answers',
      trunkIds: [trunk.sipTrunkId],
      roomConfig: new RoomConfiguration({ agents: [new RoomAgentDispatch({ agentName: 'mastra-voice' })] }),
    },
  )

  console.log(`Inbound trunk ${trunk.sipTrunkId} and dispatch rule ${rule.sipDispatchRuleId} created.`)
  console.log('\nNow in Photon → Voice → Inbound calls → Enable inbound:')
  console.log('  SIP address   sips:<your project>.sip.livekit.cloud  (the SIP URI in LiveKit → Telephony → SIP trunks)')
  console.log('  Transport     TLS')
  console.log(`  SIP username  ${authUsername}`)
  console.log(`  SIP password  ${authPassword}`)
} else if (direction === 'outbound') {
  // From Photon → Voice → Outbound calls → Enable outbound. The password is shown once.
  const { PHOTON_SIP_USERNAME, PHOTON_SIP_PASSWORD } = process.env
  if (!PHOTON_SIP_USERNAME || !PHOTON_SIP_PASSWORD) {
    throw new Error('Run with PHOTON_SIP_USERNAME and PHOTON_SIP_PASSWORD set.')
  }

  // The Photon number is the caller ID, so Jarvis calls from the number you text.
  const trunk = await sip.createSipOutboundTrunk('Photon outbound', 'sip.photon.codes:5061', [PHOTON_NUMBER], {
    transport: SIPTransport.SIP_TRANSPORT_TLS,
    authUsername: PHOTON_SIP_USERNAME,
    authPassword: PHOTON_SIP_PASSWORD,
    mediaEncryption: SIPMediaEncryption.SIP_MEDIA_ENCRYPT_ALLOW,
  })

  console.log(`Outbound trunk created. Put this in .env:\nLIVEKIT_SIP_OUTBOUND_TRUNK_ID=${trunk.sipTrunkId}`)
} else {
  console.error('Usage: pnpm livekit:setup <inbound | outbound>')
  process.exit(1)
}
