/**
 * One person = one phone number.
 *
 * The same E.164 number (like +37120000000) is the Mastra memory `resourceId`
 * on iMessage and on phone calls. That is what gives Jarvis one shared memory.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DATABASE_URL } from './env'

/** Turns any spelling of a phone number into E.164: "+37120000000". */
export function normalizePhone(raw?: string | null): string {
  if (!raw) return ''
  const value = raw.trim()

  // A SIP or tel URI: "sip:+37120000000@sip.photon.codes" -> "+37120000000"
  const uri = value.match(/^(?:sips?|tel):([^@;]+)/i)
  // An iMessage sender can also be an Apple Account email. Keep it as it is.
  if (!uri && value.includes('@')) return value.toLowerCase()

  let digits = (uri ? uri[1] : value).replace(/[^\d+]/g, '') // drop spaces, dashes, brackets
  if (digits.startsWith('00')) digits = digits.slice(2) // 00371... -> 371...
  digits = digits.replace(/\+/g, '')
  return digits ? `+${digits}` : ''
}

/** Kristian's own number. Only this number gets the real Jarvis. */
export const OWNER_PHONE = normalizePhone(process.env.OWNER_PHONE)

export function isOwner(phone?: string | null): boolean {
  return OWNER_PHONE !== '' && normalizePhone(phone) === OWNER_PHONE
}

/**
 * Stranger mode, for filming with one phone: for a few minutes, a call from
 * Kristian's own number is answered as if a stranger were calling.
 *
 * The switch is a small file next to the database, because the server and the
 * voice worker are two processes and both can read a file. It holds the time
 * at which the mode ends, so it can never stay on by accident.
 */
const STRANGER_FILE = DATABASE_URL.startsWith('file:')
  ? join(dirname(DATABASE_URL.slice('file:'.length)), 'stranger-mode')
  : ''

export function setStrangerMode(minutes: number) {
  if (!STRANGER_FILE) throw new Error('Stranger mode needs a database file (DATABASE_URL=file:/...).')
  writeFileSync(STRANGER_FILE, String(Date.now() + minutes * 60_000))
}

export function strangerModeOn(): boolean {
  try {
    return Date.now() < Number(readFileSync(STRANGER_FILE, 'utf8'))
  } catch {
    return false // no file: the mode was never switched on
  }
}

/** The memory thread that holds a person's iMessage chat with Jarvis. */
export function textThreadId(phone: string): string {
  return `texts-${phone}`
}
