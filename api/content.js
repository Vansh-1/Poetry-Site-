import { getMongo } from './_mongo.js'
import {
  exceedsBodyLimit,
  getAuthConfig,
  isJsonRequest,
  isSameOrigin,
  isWriterAuthenticated,
} from './_security.js'

const CONTENT_FIELDS = ['englishMicro', 'hinglishMicro', 'hinglishShayari']
const MAX_CONTENT_BYTES = 32 * 1024

function textOrEmpty(value) {
  return typeof value === 'string' ? value : ''
}

export function createContentHandler({
  getMongo: getMongoFn = getMongo,
  env = process.env,
  now = Date.now,
} = {}) {
  return async function contentHandler(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff')

    if (!['GET', 'PUT', 'DELETE'].includes(req.method)) {
      res.setHeader('Allow', ['GET', 'PUT', 'DELETE'])
      return res.status(405).end(`Method ${req.method} Not Allowed`)
    }

    if (req.method === 'GET') {
      res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=30, stale-while-revalidate=60')
      try {
        const { englishCollection, hinglishMicroCollection, shayariCollection } =
          await getMongoFn()
        const [englishDoc, hinglishMicroDoc, shayariDoc] = await Promise.all([
          englishCollection.findOne({ _id: 1 }),
          hinglishMicroCollection.findOne({ _id: 1 }),
          shayariCollection.findOne({ _id: 1 }),
        ])

        return res.status(200).json({
          englishMicro: textOrEmpty(englishDoc?.text),
          hinglishMicro: textOrEmpty(hinglishMicroDoc?.text),
          hinglishShayari: textOrEmpty(shayariDoc?.text),
        })
      } catch (error) {
        console.error('[api/content] Read failed', error?.name || 'Error')
        return res.status(500).json({ error: 'Content is temporarily unavailable' })
      }
    }

    res.setHeader('Cache-Control', 'no-store, max-age=0')
    if (!isSameOrigin(req, env)) {
      return res.status(403).json({ error: 'Request origin is not allowed' })
    }
    if (!getAuthConfig(env)) {
      return res.status(503).json({ error: 'Writer access is not configured' })
    }
    if (!isWriterAuthenticated(req, env, now())) {
      return res.status(401).json({ error: 'Writer login is required' })
    }
    if (!isJsonRequest(req)) {
      return res.status(415).json({ error: 'JSON is required' })
    }
    if (exceedsBodyLimit(req, MAX_CONTENT_BYTES)) {
      return res.status(413).json({ error: 'Request is too large' })
    }

    const body = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Invalid request body' })
    }

    try {
      const { englishCollection, hinglishMicroCollection, shayariCollection } =
        await getMongoFn()
      const collections = {
        englishMicro: englishCollection,
        hinglishMicro: hinglishMicroCollection,
        hinglishShayari: shayariCollection,
      }

      if (req.method === 'PUT') {
        const fields = Object.keys(body)
        if (fields.length === 0 || fields.some((field) => !CONTENT_FIELDS.includes(field))) {
          return res.status(400).json({ error: 'Choose at least one supported content field' })
        }
        if (
          fields.some(
            (field) =>
              typeof body[field] !== 'string' ||
              Buffer.byteLength(body[field], 'utf8') > MAX_CONTENT_BYTES,
          )
        ) {
          return res.status(400).json({ error: 'Content must be text under 32 KB' })
        }

        await Promise.all(
          fields.map((field) =>
            collections[field].updateOne(
              { _id: 1 },
              { $set: { text: body[field] } },
              { upsert: true },
            ),
          ),
        )
        return res.status(200).json({ success: true })
      }

      if (typeof body.piece !== 'string') {
        return res.status(400).json({ error: 'Choose a content field to delete' })
      }
      const fieldByPiece = {
        english: 'englishMicro',
        hinglishMicro: 'hinglishMicro',
        hinglishShayari: 'hinglishShayari',
      }
      const field = fieldByPiece[body.piece]
      if (!field) return res.status(400).json({ error: 'Unknown piece to delete' })

      await collections[field].updateOne(
        { _id: 1 },
        { $set: { text: '' } },
        { upsert: true },
      )
      return res.status(200).json({ success: true })
    } catch (error) {
      console.error('[api/content] Write failed', error?.name || 'Error')
      return res.status(500).json({ error: 'Content could not be saved' })
    }
  }
}

export default createContentHandler()
