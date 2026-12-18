import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.OWNER_PHONE = '+371 2000 0000'
process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), 'jarvis-test-')), 'jarvis.db')}` // phone.ts keeps stranger mode next to the db
const { isOwner, normalizePhone, OWNER_PHONE, textThreadId } = await import('../src/mastra/phone')

test('every spelling of a number becomes the same E.164 id', () => {
  const spellings = [
    '+37120000000', // LiveKit `sip.phoneNumber` and Photon's iMessage handle
    '+371 2000 0000',
    '+371-2000-0000',
    '(+371) 20000000',
    '0037120000000',
    '37120000000', // some SIP providers drop the plus
    'tel:+37120000000',
    'sip:+37120000000@sip.photon.codes',
    'sips:+37120000000@sip.photon.codes;transport=tls',
  ]
  for (const spelling of spellings) assert.equal(normalizePhone(spelling), '+37120000000', spelling)
})

test('an iMessage email sender stays an email', () => {
  assert.equal(normalizePhone('Kristian@Example.com'), 'kristian@example.com')
})

test('nothing in, nothing out', () => {
  assert.equal(normalizePhone(undefined), '')
  assert.equal(normalizePhone(null), '')
  assert.equal(normalizePhone('  '), '')
  assert.equal(normalizePhone('anonymous'), '')
})

test('the owner is recognised on both channels, strangers are not', () => {
  assert.equal(OWNER_PHONE, '+37120000000')
  assert.equal(isOwner('+37120000000'), true) // a call
  assert.equal(isOwner('+371 2000 0000'), true) // a text
  assert.equal(isOwner('+14155550123'), false)
  assert.equal(isOwner(''), false)
  assert.equal(isOwner(undefined), false)
})

test('the text thread id comes from the number', () => {
  assert.equal(textThreadId('+37120000000'), 'texts-+37120000000')
})
