import { getMongo } from './_mongo.js'
import {
  clearWriterCookie,
  consumeRateLimit,
  constantTimeEqual,
  createWriterSessionToken,
  exceedsBodyLimit,
  getAuthConfig,
  getClientFingerprint,
  isJsonRequest,
  isSameOrigin,
  isWriterAuthenticated,
  setWriterCookie,
} from './_security.js'

export function createAuthHandler({
  getMongo: getMongoFn = getMongo,
  rateLimit = consumeRateLimit,
  env = process.env,
  now = Date.now,
} = {}) {
  return async function authHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store, max-age=0')
    res.setHeader('Pragma', 'no-cache')
    res.setHeader('X-Content-Type-Options', 'nosniff')

    if (req.method === 'GET') {
      if (!getAuthConfig(env)) {
        return res.status(503).json({ error: 'Writer access is not configured' })
      }
      return res.status(200).json({ authenticated: isWriterAuthenticated(req, env, now()) })
    }

    if (req.method === 'POST') {
      if (!isSameOrigin(req, env)) {
        return res.status(403).json({ error: 'Request origin is not allowed' })
      }
      if (!isJsonRequest(req)) {
        return res.status(415).json({ error: 'JSON is required' })
      }
      if (exceedsBodyLimit(req, 1024)) {
        return res.status(413).json({ error: 'Request is too large' })
      }

      const config = getAuthConfig(env)
      if (!config) {
        return res.status(503).json({ error: 'Writer access is not configured' })
      }

      const secret = req.body?.secret
      if (typeof secret !== 'string' || secret.length > 256) {
        return res.status(400).json({ error: 'Writer key is required' })
      }

      try {
        const { rateLimits } = await getMongoFn()
        const key = 'login:' + getClientFingerprint(req, config.sessionSecret)
        const allowed = await rateLimit(rateLimits, key, {
          limit: 8,
          windowMs: 15 * 60 * 1000,
          now: now(),
        })
        if (!allowed) {
          res.setHeader('Retry-After', '900')
          return res.status(429).json({ error: 'Too many attempts. Try again later.' })
        }

        if (!constantTimeEqual(secret, config.writerSecret)) {
          return res.status(401).json({ error: 'Writer key is incorrect' })
        }

        await rateLimits.deleteOne({ _id: key })
        setWriterCookie(res, createWriterSessionToken(config.sessionSecret, now()), env)
        return res.status(200).json({ authenticated: true })
      } catch (error) {
        console.error('[api/auth] Request failed', error?.name || 'Error')
        return res.status(500).json({ error: 'Authentication is temporarily unavailable' })
      }
    }

    if (req.method === 'DELETE') {
      if (!isSameOrigin(req, env)) {
        return res.status(403).json({ error: 'Request origin is not allowed' })
      }
      clearWriterCookie(res, env)
      return res.status(200).json({ authenticated: false })
    }

    res.setHeader('Allow', ['GET', 'POST', 'DELETE'])
    return res.status(405).end(`Method ${req.method} Not Allowed`)
  }
}

export default createAuthHandler()
