import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'

import { createSession, readSession } from '../auth.js'
import { createServer } from '../server.js'

const secret = 'test-secret-with-at-least-thirty-two-bytes'
const allowedUserIds = new Set(['user-1'])
const userProfile = { id: 'user-1', handle: 'Chart Author' }

test('sessions are restricted, signed, and expire', () => {
  const session = createSession(userProfile, secret, allowedUserIds, 1_000)
  assert.ok(session)
  assert.equal(readSession(session.session, secret, allowedUserIds, 2_000).userId, 'user-1')
  assert.equal(readSession(`${session.session}x`, secret, allowedUserIds, 2_000), undefined)
  assert.equal(readSession(session.session, secret, new Set(['other-user']), 2_000), undefined)
  assert.equal(readSession(session.session, secret, allowedUserIds, session.expiration), undefined)
  assert.equal(createSession({ ...userProfile, id: 'other-user' }, secret, allowedUserIds), undefined)
})

test('level uploads persist blobs and make the chart discoverable', async (t) => {
  const store = createMemoryStore()
  const { app, sonolus } = createServer({
    env: {
      SONOLUS_ALLOWED_USER_IDS: 'user-1,user-2',
      SESSION_SECRET: secret,
      SONOLUS_ADDRESS: 'https://teamdc.example',
    },
    store,
  })

  const server = app.listen(0)
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      }),
  )
  await once(server, 'listening')
  const baseUrl = `http://127.0.0.1:${server.address().port}`

  const infoResponse = await fetch(`${baseUrl}/sonolus/levels/info`)
  assert.equal(infoResponse.status, 200)
  const info = await infoResponse.json()
  assert.ok(info.creates.some(({ type }) => type === 'upload'))
  assert.equal(info.creates[0].options.length, 6)
  const emptyListResponse = await fetch(`${baseUrl}/sonolus/levels/list`)
  assert.equal((await emptyListResponse.json()).items.length, 0)
  const deletedLevelResponse = await fetch(
    `${baseUrl}/sonolus/levels/UnCh-334e2d71b0d64ff3af76869871d9af1d`,
  )
  assert.equal(deletedLevelResponse.status, 404)
  await deletedLevelResponse.arrayBuffer()

  const files = {
    cover: Buffer.from('cover image'),
    bgm: Buffer.from('music bytes'),
    data: Buffer.from('{"version":1,"entities":[]}'),
  }
  const options = Object.fromEntries(
    Object.entries(files).map(([field, data]) => [field, sha1(data)]),
  )
  const session = createSession(userProfile, secret, allowedUserIds).session
  const created = await sonolus.level.createHandler({
    session,
    value: {
      options: { title: 'New chart', artists: 'Artist', preview: '', ...options },
    },
  })

  assert.equal(created.hashes.length, 3)
  assert.equal(
    await sonolus.level.preUploadHandler({ session, key: created.key }),
    true,
  )
  const secondAllowedSession = createSession(
    { id: 'user-2', handle: 'Other Author' },
    secret,
    new Set(['user-1', 'user-2']),
  ).session
  assert.equal(
    (await sonolus.level.preUploadHandler({ session: secondAllowedSession, key: created.key }))[0],
    400,
  )

  const response = await sonolus.level.uploadHandler({
    session,
    key: created.key,
    files: Object.entries(files).map(([field, buffer]) => ({
      originalname: options[field],
      buffer,
      mimetype: 'application/octet-stream',
    })),
  })

  assert.equal(response.shouldUpdateInfo, true)
  assert.equal(
    (await store.getBuffer(`repository/${options.data}`)).toString(),
    '{"version":1,"entities":[]}',
  )

  const listResponse = await fetch(`${baseUrl}/sonolus/levels/list`)
  assert.equal(listResponse.status, 200)
  const list = await listResponse.json()
  assert.equal(list.items.length, 1)
  assert.equal(list.items[0].title, 'New chart')

  const detailResponse = await fetch(`${baseUrl}/sonolus/levels/${response.shouldNavigateToItem}`)
  assert.equal(detailResponse.status, 200)
  const detail = await detailResponse.json()
  assert.equal(detail.item.source, 'https://teamdc.example')
  assert.equal(detail.item.data.hash, options.data)
  assert.equal(await store.getJson(`pending/${created.key}.json`), null)
  const engineAssetResponse = await fetch(
    `${baseUrl}/sonolus/repository/${detail.item.engine.playData.hash}`,
  )
  assert.equal(engineAssetResponse.status, 200)
  await engineAssetResponse.arrayBuffer()

  const staticAssetResponse = await fetch(`${baseUrl}/sonolus/skins/list`)
  assert.equal(staticAssetResponse.status, 200)
  assert.equal((await staticAssetResponse.json()).items[0].name, 'NR-V3-S1-JP')

  const staticLevelResponse = await fetch(
    `${baseUrl}/sonolus/levels/UnCh-334e2d71b0d64ff3af76869871d9af1d`,
  )
  assert.equal(staticLevelResponse.status, 404)
  await staticLevelResponse.arrayBuffer()
})

test('uploads reject files whose bytes do not match their SHA-1 names', async () => {
  const store = createMemoryStore()
  const { sonolus } = createServer({
    env: {
      SONOLUS_ALLOWED_USER_IDS: 'user-1',
      SESSION_SECRET: secret,
    },
    store,
  })
  const session = createSession(userProfile, secret, allowedUserIds).session
  const expected = {
    cover: sha1(Buffer.from('cover')),
    bgm: sha1(Buffer.from('bgm')),
    data: sha1(Buffer.from('data')),
  }
  const created = await sonolus.level.createHandler({
    session,
    value: { options: { title: 'Chart', artists: 'Artist', preview: '', ...expected } },
  })
  const result = await sonolus.level.uploadHandler({
    session,
    key: created.key,
    files: Object.entries(expected).map(([field, hash]) => ({
      originalname: hash,
      buffer: Buffer.from(`${field}-tampered`),
      mimetype: 'application/octet-stream',
    })),
  })

  assert.deepEqual(result, [400, `The uploaded file ${expected.cover} failed its SHA-1 check.`])
  assert.deepEqual(await store.listKeys('levels/'), [])
})

function sha1(data) {
  return createHash('sha1').update(data).digest('hex')
}

function createMemoryStore() {
  const objects = new Map()
  return {
    async getBuffer(key) {
      return objects.get(key) ?? null
    },
    async getJson(key) {
      const value = objects.get(key)
      return value ? JSON.parse(value.toString('utf8')) : null
    },
    async putBuffer(key, value) {
      objects.set(key, Buffer.from(value))
    },
    async putJson(key, value) {
      objects.set(key, Buffer.from(JSON.stringify(value)))
    },
    async delete(key) {
      objects.delete(key)
    },
    async listKeys(prefix) {
      return [...objects.keys()].filter((key) => key.startsWith(prefix))
    },
  }
}
