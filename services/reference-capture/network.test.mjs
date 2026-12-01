import assert from 'node:assert/strict'
import { test } from 'node:test'
import { publicURL, resolvePublic } from './network.mjs'

test('accepts public web URLs and rejects local addresses, custom ports and credentials', () => {
  assert.equal(publicURL('https://www.cthrcc.com/budget').pathname, '/budget')
  for (const value of ['http://127.0.0.1/', 'http://[::1]/', 'https://cms.internal/',
    'https://www.cthrcc.com:6443/', 'https://user@www.cthrcc.com/', 'file:///etc/hosts']) {
    assert.throws(() => publicURL(value))
  }
})

test('rejects a hostname with any non-public DNS answer', async () => {
  const publicAddress = { address: '8.8.8.8', family: 4 }
  assert.equal(await resolvePublic('www.cthrcc.com', async () => [publicAddress]), publicAddress)
  for (const answer of [{ address: '10.0.0.9', family: 4 }, { address: '169.254.169.254', family: 4 },
    { address: '::ffff:127.0.0.1', family: 6 }, { address: 'fd00::1', family: 6 }]) {
    await assert.rejects(resolvePublic('www.cthrcc.com', async () => [publicAddress, answer]))
  }
})
