import assert from 'node:assert/strict'
import test from 'node:test'
import { createAuthHandler } from '../api/auth.js'
import { createContentHandler } from '../api/content.js'
import { createMessagesHandler } from '../api/messages.js'
import {
  constantTimeEqual,
  createWriterSessionToken,
  getAuthConfig,
  getClientFingerprint,
  isSameOrigin,
  verifyWriterSessionToken,
} from '../api/_security.js'

const NOW = 1_800_000_000_000
const ENV = {
  NODE_ENV: 'production',
  VERCEL_ENV: 'production',
  WRITER_SECRET: 'writer-key-0123456789-abcdefghijklmnop',
  SESSION_SECRET: 'session-key-0123456789-abcdefghijklmnop',
}
const ORIGIN_HEADERS = {
  host: 'poetry.example',
  origin: 'https://poetry.example',
  'x-forwarded-proto': 'https',
}
const SESSION = createWriterSessionToken(ENV.SESSION_SECRET, NOW)
const COOKIE = 'writer_session=' + SESSION

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    status(code) {
      this.statusCode = code
      return this
    },
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
      return this
    },
    json(body) {
      this.body = body
      return this
    },
    end(body) {
      this.body = body
      return this
    },
  }
}

function request(method, { body, headers = {}, cookie } = {}) {
  const payloadHeaders = body === undefined ? {} : {
    'content-type': 'application/json',
    'content-length': String(Buffer.byteLength(JSON.stringify(body))),
  }
  return {
    method,
    body,
    headers: {
      ...ORIGIN_HEADERS,
      ...payloadHeaders,
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    socket: { remoteAddress: '127.0.0.1' },
  }
}

function collection(initial = null) {
  const result = {
    document: initial,
    updates: [],
    inserts: [],
    deletes: [],
    findOne: async () => result.document,
    updateOne: async (filter, update, options) => {
      result.updates.push({ filter, update, options })
      result.document = { _id: filter._id, ...update.$set }
      return { acknowledged: true }
    },
    insertOne: async (document) => {
      result.inserts.push(document)
      return { insertedId: 'message-1' }
    },
    deleteOne: async (filter) => {
      result.deletes.push(filter)
      return { deletedCount: 1 }
    },
    find: () => ({
      sort() { return this },
      limit() { return this },
      toArray: async () => result.inserts,
    }),
  }
  return result
}

function fakeMongo() {
  const englishCollection = collection({ _id: 1, text: 'English verse' })
  const hinglishMicroCollection = collection({ _id: 1, text: 'Hinglish micro' })
  const shayariCollection = collection({ _id: 1, text: 'First line\nSecond line' })
  const messagesCollection = collection()
  const rateLimits = collection()

  return {
    englishCollection,
    hinglishMicroCollection,
    shayariCollection,
    messagesCollection,
    rateLimits,
  }
}

test('auth configuration fails closed and requires strong secrets', () => {
  assert.equal(getAuthConfig({}), null)
  assert.equal(getAuthConfig({ WRITER_SECRET: 'short', SESSION_SECRET: 'also short' }), null)
  assert.ok(getAuthConfig(ENV))
})

test('writer session signatures reject tampering, wrong keys, and expired tokens', () => {
  assert.equal(verifyWriterSessionToken(SESSION, ENV.SESSION_SECRET, NOW), true)
  assert.equal(verifyWriterSessionToken(SESSION, 'wrong-secret'.repeat(4), NOW), false)
  assert.equal(verifyWriterSessionToken(SESSION + 'x', ENV.SESSION_SECRET, NOW), false)
  assert.equal(verifyWriterSessionToken(SESSION, ENV.SESSION_SECRET, NOW + 9 * 60 * 60 * 1000), false)
  assert.equal(constantTimeEqual('same', 'same'), true)
  assert.equal(constantTimeEqual('same', 'different'), false)
})

test('same-origin validation rejects cross-site and malformed origins', () => {
  assert.equal(isSameOrigin(request('POST')), true)
  assert.equal(isSameOrigin(request('POST', { headers: { origin: 'https://attacker.example' } })), false)
  assert.equal(isSameOrigin(request('POST', { headers: { origin: 'not a URL' } })), false)
})

test('client rate-limit fingerprints do not expose the raw network address', () => {
  const req = request('POST')
  const first = getClientFingerprint(req, ENV.SESSION_SECRET)
  assert.equal(first, getClientFingerprint(req, ENV.SESSION_SECRET))
  assert.notEqual(first, '127.0.0.1')
  assert.notEqual(first, getClientFingerprint(request('POST', { headers: { 'x-forwarded-for': '192.0.2.4' } }), ENV.SESSION_SECRET))
})

test('auth status fails closed when writer secrets are not configured', async () => {
  const handler = createAuthHandler({ env: {}, now: () => NOW })
  const res = response()
  await handler(request('GET'), res)
  assert.equal(res.statusCode, 503)
  assert.equal(res.headers['cache-control'], 'no-store, max-age=0')
})

test('login rejects incorrect keys and issues an HttpOnly, Secure, SameSite cookie on success', async () => {
  const mongo = fakeMongo()
  const handler = createAuthHandler({
    env: ENV,
    now: () => NOW,
    getMongo: async () => mongo,
    rateLimit: async () => true,
  })

  const rejected = response()
  await handler(request('POST', { body: { secret: 'wrong' } }), rejected)
  assert.equal(rejected.statusCode, 401)
  assert.equal(rejected.headers['set-cookie'], undefined)

  const accepted = response()
  await handler(request('POST', { body: { secret: ENV.WRITER_SECRET } }), accepted)
  assert.equal(accepted.statusCode, 200)
  assert.match(accepted.headers['set-cookie'], /HttpOnly/)
  assert.match(accepted.headers['set-cookie'], /Secure/)
  assert.match(accepted.headers['set-cookie'], /SameSite=Strict/)
  assert.match(accepted.headers['set-cookie'], /Path=\/api/)
  assert.equal(mongo.rateLimits.deletes.length, 1)

  const cookie = accepted.headers['set-cookie'].split(';')[0]
  const status = response()
  await handler(request('GET', { cookie }), status)
  assert.deepEqual(status.body, { authenticated: true })
})

test('login rejects cross-origin requests and applies a retry window', async () => {
  const mongo = fakeMongo()
  let allowed = false
  const handler = createAuthHandler({
    env: ENV,
    now: () => NOW,
    getMongo: async () => mongo,
    rateLimit: async () => allowed,
  })
  const crossOrigin = response()
  await handler(request('POST', { body: { secret: ENV.WRITER_SECRET }, headers: { origin: 'https://attacker.example' } }), crossOrigin)
  assert.equal(crossOrigin.statusCode, 403)

  const limited = response()
  await handler(request('POST', { body: { secret: ENV.WRITER_SECRET } }), limited)
  assert.equal(limited.statusCode, 429)
  assert.equal(limited.headers['retry-after'], '900')
})

test('public content reads remain public and return only text fields', async () => {
  const mongo = fakeMongo()
  const handler = createContentHandler({ env: ENV, now: () => NOW, getMongo: async () => mongo })
  const res = response()
  await handler(request('GET'), res)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.body, {
    englishMicro: 'English verse',
    hinglishMicro: 'Hinglish micro',
    hinglishShayari: 'First line\nSecond line',
  })
  assert.match(res.headers['cache-control'], /s-maxage=30/)
})

test('content writes require an authenticated same-origin session and validate partial updates', async () => {
  const mongo = fakeMongo()
  const handler = createContentHandler({ env: ENV, now: () => NOW, getMongo: async () => mongo })

  const anonymous = response()
  await handler(request('PUT', { body: { hinglishShayari: 'Changed' } }), anonymous)
  assert.equal(anonymous.statusCode, 401)
  assert.equal(mongo.shayariCollection.updates.length, 0)

  const crossOrigin = response()
  await handler(request('PUT', {
    body: { hinglishShayari: 'Changed' },
    cookie: COOKIE,
    headers: { origin: 'https://attacker.example' },
  }), crossOrigin)
  assert.equal(crossOrigin.statusCode, 403)

  const invalid = response()
  await handler(request('PUT', { body: { hinglishShayari: { $ne: '' } }, cookie: COOKIE }), invalid)
  assert.equal(invalid.statusCode, 400)

  const accepted = response()
  await handler(request('PUT', { body: { hinglishShayari: 'Updated poem' }, cookie: COOKIE }), accepted)
  assert.equal(accepted.statusCode, 200)
  assert.equal(mongo.shayariCollection.updates.at(-1).update.$set.text, 'Updated poem')
  assert.equal(mongo.englishCollection.updates.length, 0)
})

test('content deletion requires a session and only accepts known poem types', async () => {
  const mongo = fakeMongo()
  const handler = createContentHandler({ env: ENV, now: () => NOW, getMongo: async () => mongo })

  const invalid = response()
  await handler(request('DELETE', { body: { piece: 'another-user' }, cookie: COOKIE }), invalid)
  assert.equal(invalid.statusCode, 400)

  const accepted = response()
  await handler(request('DELETE', { body: { piece: 'hinglishShayari' }, cookie: COOKIE }), accepted)
  assert.equal(accepted.statusCode, 200)
  assert.equal(mongo.shayariCollection.updates.at(-1).update.$set.text, '')
})

test('message reads are private to the writer', async () => {
  const mongo = fakeMongo()
  mongo.messagesCollection.inserts.push({ _id: 'one', name: 'Reader', message: 'A private note', createdAt: new Date(NOW) })
  let reads = 0
  const handler = createMessagesHandler({
    env: ENV,
    now: () => NOW,
    getMongo: async () => { reads += 1; return mongo },
    rateLimit: async () => true,
  })

  const anonymous = response()
  await handler(request('GET'), anonymous)
  assert.equal(anonymous.statusCode, 401)
  assert.equal(reads, 0)

  const owner = response()
  await handler(request('GET', { cookie: COOKIE }), owner)
  assert.equal(owner.statusCode, 200)
  assert.equal(owner.body.messages[0].message, 'A private note')
  assert.equal(owner.headers['cache-control'], 'no-store, max-age=0')
})

test('public message submission validates, rate-limits, and returns no stored message data', async () => {
  const mongo = fakeMongo()
  let allowed = true
  const handler = createMessagesHandler({
    env: ENV,
    now: () => NOW,
    getMongo: async () => mongo,
    rateLimit: async () => allowed,
  })

  const empty = response()
  await handler(request('POST', { body: { message: '   ' } }), empty)
  assert.equal(empty.statusCode, 400)
  assert.equal(mongo.messagesCollection.inserts.length, 0)

  const crossOrigin = response()
  await handler(request('POST', {
    body: { message: 'hello' },
    headers: { origin: 'https://attacker.example' },
  }), crossOrigin)
  assert.equal(crossOrigin.statusCode, 403)

  allowed = false
  const limited = response()
  await handler(request('POST', { body: { message: 'hello' } }), limited)
  assert.equal(limited.statusCode, 429)
  assert.equal(mongo.messagesCollection.inserts.length, 0)

  allowed = true
  const accepted = response()
  await handler(request('POST', { body: { name: ' Reader ', message: '  hello  ' } }), accepted)
  assert.equal(accepted.statusCode, 201)
  assert.deepEqual(accepted.body, { success: true })
  assert.deepEqual(mongo.messagesCollection.inserts[0], {
    name: 'Reader',
    message: 'hello',
    createdAt: new Date(NOW),
  })
})

test('messages reject oversized content and unsupported methods', async () => {
  const mongo = fakeMongo()
  const handler = createMessagesHandler({ env: ENV, now: () => NOW, getMongo: async () => mongo })

  const oversized = response()
  await handler(request('POST', { body: { message: 'hello' }, headers: { 'content-length': '9000' } }), oversized)
  assert.equal(oversized.statusCode, 413)

  const unsupported = response()
  await handler(request('DELETE'), unsupported)
  assert.equal(unsupported.statusCode, 405)
  assert.deepEqual(unsupported.headers.allow, ['GET', 'POST'])
})
