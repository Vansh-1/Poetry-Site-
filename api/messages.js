import { getMongo } from './_mongo.js'
import {
  consumeRateLimit,
  exceedsBodyLimit,
  getAuthConfig,
  getClientFingerprint,
  isJsonRequest,
  isSameOrigin,
  isWriterAuthenticated,
} from './_security.js'

const MAX_MESSAGE_BYTES = 8 * 1024
const MAX_MESSAGE_LENGTH = 2000
const MAX_NAME_LENGTH = 80

export function createMessagesHandler({
  getMongo: getMongoFn = getMongo,
  rateLimit = consumeRateLimit,
  env = process.env,
  now = Date.now,
} = {}) {
  return async function messagesHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store, max-age=0')
    res.setHeader('X-Content-Type-Options', 'nosniff')

    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', ['GET', 'POST'])
      return res.status(405).end(`Method ${req.method} Not Allowed`)
    }

    if (req.method === 'GET') {
      if (!getAuthConfig(env)) {
        return res.status(503).json({ error: 'Writer access is not configured' })
      }
      if (!isWriterAuthenticated(req, env, now())) {
        return res.status(401).json({ error: 'Writer login is required' })
      }

      try {
        const { messagesCollection } = await getMongoFn()
        const results = await messagesCollection
          .find({})
          .sort({ createdAt: -1 })
          .limit(50)
          .toArray()

        return res.status(200).json({
          messages: results.map((message) => ({
            id: String(message._id),
            name: message.name || 'Anonymous',
            message: message.message || '',
            createdAt: message.createdAt,
          })),
        })
      } catch (error) {
        console.error('[api/messages] Read failed', error?.name || 'Error')
        return res.status(500).json({ error: 'Messages are temporarily unavailable' })
      }
    }

    if (!isSameOrigin(req, env)) {
      return res.status(403).json({ error: 'Request origin is not allowed' })
    }
    if (!isJsonRequest(req)) {
      return res.status(415).json({ error: 'JSON is required' })
    }
    if (exceedsBodyLimit(req, MAX_MESSAGE_BYTES)) {
      return res.status(413).json({ error: 'Request is too large' })
    }

    const body = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Invalid request body' })
    }

    const message = typeof body.message === 'string' ? body.message.trim() : ''
    const name = body.name === undefined ? '' : body.name
    if (typeof name !== 'string') {
      return res.status(400).json({ error: 'Name must be text' })
    }
    if (!message) return res.status(400).json({ error: 'Message is required' })
    if (message.length > MAX_MESSAGE_LENGTH || name.trim().length > MAX_NAME_LENGTH) {
      return res.status(400).json({ error: 'Message or name is too long' })
    }

    try {
      const { messagesCollection, rateLimits } = await getMongoFn()
      const fingerprintSecret = env.SESSION_SECRET || env.MONGODB_URI || env.WRITER_SECRET || 'development-rate-limit'
      const key = 'message:' + getClientFingerprint(req, fingerprintSecret)
      const allowed = await rateLimit(rateLimits, key, {
        limit: 5,
        windowMs: 15 * 60 * 1000,
        now: now(),
      })
      if (!allowed) {
        res.setHeader('Retry-After', '900')
        return res.status(429).json({ error: 'Too many messages. Try again later.' })
      }

      await messagesCollection.insertOne({
        name: name.trim() || 'Anonymous',
        message,
        createdAt: new Date(now()),
      })
      return res.status(201).json({ success: true })
    } catch (error) {
      console.error('[api/messages] Write failed', error?.name || 'Error')
      return res.status(500).json({ error: 'Message could not be sent' })
    }
  }
}

export default createMessagesHandler()
