import crypto from 'node:crypto'
import { test } from '@japa/runner'
import SecretShare from '#models/secret_share'

test.group('SecretShare password verification', () => {
  test('accepts the password matching the stored SHA-256 hash', ({ assert }) => {
    const share = new SecretShare()
    share.passwordHash = crypto.createHash('sha256').update('correct horse').digest('hex')

    assert.isTrue(share.verifyPassword('correct horse'))
    assert.isFalse(share.verifyPassword('wrong horse'))
  })

  test('allows any password when the share has no password', ({ assert }) => {
    const share = new SecretShare()
    share.passwordHash = null

    assert.isTrue(share.verifyPassword('anything'))
  })
})
