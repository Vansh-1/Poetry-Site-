import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

export const WRITER_COOKIE = 'writer_session'
export const WRITER_SESSION_TTL_SECONDS = 8 * 60 * 60

export function getAuthConfig(env = process.env) {
  const writerSecret = env.WRITER_SECRET
  const sessionSecret = env.SESSION_SECRET

  if (
    typeof writerSecret !== 'string' ||
    Buffer.byteLength(writerSecret, 'utf8') < 32 ||
    typeof sessionSecret !== 'string' ||
    Buffer.byteLength(sessionSecret, 'utf8') < 32
  ) {
    return null
  }

  return { writerSecret, sessionSecret }
}

export function constantTimeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false

  const leftDigest = createHash('sha256').update(left, 'utf8').digest()
  const rightDigest = createHash('sha256').update(right, 'utf8').digest()
  return timingSafeEqual(leftDigest, rightDigest)
}

export function isSameOrigin(req, env = process.env) {
  const originHeader = req.headers?.origin
  const hostHeader = req.headers?.['x-forwarded-host'] || req.headers?.host
  const protocolHeader =
    req.headers?.['x-forwarded-proto'] ||
    (env.NODE_ENV === 'production' || env.VERCEL_ENV ? 'https' : 'http')

  if (typeof originHeader !== 'string' || typeof hostHeader !== 'string') return false

  try {
    const origin = new URL(originHeader)
    const host = hostHeader.split(',')[0].trim().toLowerCase()
    const protocol = protocolHeader.split(',')[0].trim().replace(/:$/, '').toLowerCase()

    return origin.host.toLowerCase() === host && origin.protocol === protocol + ':'
  } catch {
    return false
  }
}

export function createWriterSessionToken(secret, now = Date.now()) {
  const payload = Buffer.from(
    JSON.stringify({ version: 1, role: 'writer', expiresAt: Math.floor(now / 1000) + WRITER_SESSION_TTL_SECONDS }),
  ).toString('base64url')
  const signature = createHmac('sha256', secret).update(payload).digest('base64url')
  return payload + '.' + signature
}

export function verifyWriterSessionToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 1024 || typeof secret !== 'string') return false

  const [payload, signature, extra] = token.split('.')
  if (!payload || !signature || extra !== undefined) return false

  const expected = createHmac('sha256', secret).update(payload).digest()
  const actual = Buffer.from(signature, 'base64url')
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false

  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    return (
      claims?.version === 1 &&
      claims?.role === 'writer' &&
      Number.isSafeInteger(claims?.expiresAt) &&
      claims.expiresAt > Math.floor(now / 1000)
    )
  } catch {
    return false
  }
}

function readWriterCookie(req) {
  const cookieHeader = req.headers?.cookie
  if (typeof cookieHeader !== 'string') return ''

  for (const pair of cookieHeader.split(';')) {
    const separator = pair.indexOf('=')
    if (separator < 0) continue
    if (pair.slice(0, separator).trim() === WRITER_COOKIE) {
      return pair.slice(separator + 1).trim()
    }
  }

  return ''
}

export function isWriterAuthenticated(req, env = process.env, now = Date.now()) {
  const config = getAuthConfig(env)
  return Boolean(
    config && verifyWriterSessionToken(readWriterCookie(req), config.sessionSecret, now),
  )
}

export function setWriterCookie(res, token, env = process.env) {
  const secure = env.NODE_ENV === 'production' || Boolean(env.VERCEL)
  const secureAttribute = secure ? '; Secure' : ''
  res.setHeader(
    'Set-Cookie',
    WRITER_COOKIE + '=' + token +
      '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' +
      WRITER_SESSION_TTL_SECONDS +
      secureAttribute,
  )
}

export function clearWriterCookie(res, env = process.env) {
  const secure = env.NODE_ENV === 'production' || Boolean(env.VERCEL)
  const secureAttribute = secure ? '; Secure' : ''
  res.setHeader(
    'Set-Cookie',
    WRITER_COOKIE + '=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT' +
      secureAttribute,
  )
}

export function isJsonRequest(req) {
  const contentType = req.headers?.['content-type']
  return typeof contentType === 'string' && /^application\/json(?:\s*;|$)/i.test(contentType)
}

export function exceedsBodyLimit(req, maxBytes) {
  const rawLength = req.headers?.['content-length']
  if (rawLength === undefined) return false
  const length = Number(rawLength)
  return !Number.isFinite(length) || length < 0 || length > maxBytes
}

export function getClientFingerprint(req, secret = 'development-rate-limit') {
  const forwarded = req.headers?.['x-forwarded-for']
  const address =
    req.ip ||
    (typeof forwarded === 'string' && forwarded.split(',').at(-1).trim()) ||
    req.socket?.remoteAddress ||
    'unknown'

  return createHmac('sha256', secret).update(String(address)).digest('hex')
}

export async function consumeRateLimit(collection, key, { limit, windowMs, now = Date.now() }) {
  const nowDate = new Date(now)
  const expiry = new Date(now + windowMs)
  const update = [
    {
      $set: {
        count: {
          $cond: [
            { $gt: [{ $ifNull: ['$expiresAt', new Date(0)] }, nowDate] },
            { $add: [{ $ifNull: ['$count', 0] }, 1] },
            1,
          ],
        },
        expiresAt: {
          $cond: [
            { $gt: [{ $ifNull: ['$expiresAt', new Date(0)] }, nowDate] },
            '$expiresAt',
            expiry,
          ],
        },
      },
    },
  ]

  let result
  try {
    result = await collection.findOneAndUpdate(
      { _id: key },
      update,
      { upsert: true, returnDocument: 'after' },
    )
  } catch (error) {
    if (error?.code !== 11000) throw error
    result = await collection.findOneAndUpdate(
      { _id: key },
      update,
      { returnDocument: 'after' },
    )
  }

  const document = result?.value ?? result
  return Number.isSafeInteger(document?.count) && document.count <= limit
}
