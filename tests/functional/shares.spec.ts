import { test } from '@japa/runner'
import SecretShare from '#models/secret_share'

type ShareResponse = {
  success: boolean
  accessId: string
  receiptId: string
  expiresAt: string
}

test.group('encrypted shares HTTP flow', (group) => {
  group.each.setup(async () => {
    await SecretShare.query().delete()
  })

  test('redirects the home page to the share page', async ({ client, assert }) => {
    const response = await client.get('/').redirects(0).send()

    response.assertStatus(302)
    assert.equal(response.header('location'), '/share')
  })

  test('creates, reads, and burns an encrypted share once', async ({ client, assert }) => {
    const createResponse = await client
      .post('/share')
      .withCsrfToken()
      .json({
        encryptedText: 'client-side ciphertext',
        expiration: '5m',
        password: null,
      })
      .send()

    createResponse.assertStatus(200)
    const created = createResponse.body() as ShareResponse
    assert.isTrue(created.success)
    assert.match(created.accessId, /^[a-f0-9]{64}$/)
    assert.match(created.receiptId, /^[a-f0-9]{64}$/)

    const pageResponse = await client.get(`/share/${created.accessId}`).send()
    pageResponse.assertStatus(200)
    pageResponse.assertTextIncludes(created.accessId)

    const readResponse = await client
      .post(`/share/${created.accessId}`)
      .withCsrfToken()
      .json({})
      .send()

    readResponse.assertStatus(200)
    readResponse.assertBody({
      success: true,
      encryptedText: 'client-side ciphertext',
    })

    const receipt = await SecretShare.findByReceiptId(created.receiptId)
    assert.exists(receipt)
    assert.isNull(receipt?.encryptedText)
    assert.exists(receipt?.viewedAt)

    const secondReadResponse = await client
      .post(`/share/${created.accessId}`)
      .withCsrfToken()
      .json({})
      .send()

    secondReadResponse.assertStatus(404)
  })

  test('rejects an incorrect password without burning the share', async ({ client, assert }) => {
    const createResponse = await client
      .post('/share')
      .withCsrfToken()
      .json({
        encryptedText: 'protected ciphertext',
        expiration: '1h',
        password: 'correct password',
      })
      .send()

    createResponse.assertStatus(200)
    const created = createResponse.body() as ShareResponse

    const wrongPasswordResponse = await client
      .post(`/share/${created.accessId}`)
      .withCsrfToken()
      .json({ password: 'incorrect password' })
      .send()

    wrongPasswordResponse.assertStatus(401)
    wrongPasswordResponse.assertBody({
      success: false,
      message: 'Invalid password',
    })

    const untouched = await SecretShare.findByReceiptId(created.receiptId)
    assert.exists(untouched)
    assert.isNotNull(untouched?.encryptedText)
    assert.isNull(untouched?.viewedAt)
  })

  test('hands the ciphertext to only one of several simultaneous readers', async ({
    client,
    assert,
  }) => {
    const share = await SecretShare.createShare('raced ciphertext', '5m')

    const responses = await Promise.all(
      Array.from({ length: 3 }, () =>
        client.post(`/share/${share.accessId}`).withCsrfToken().json({}).send()
      )
    )

    const statuses = responses.map((response) => response.status()).sort()
    assert.deepEqual(statuses, [200, 404, 404])
  })
})
