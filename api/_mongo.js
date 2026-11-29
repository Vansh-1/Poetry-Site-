import { MongoClient } from 'mongodb'

let connectionPromise

function shouldUseTls(uri) {
  const production =
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL_ENV === 'production' ||
    process.env.VERCEL_ENV === 'preview'
  if (production) {
    let uriOptions
    try {
      uriOptions = new URL(uri).searchParams
    } catch {
      throw new Error('MONGODB_URI is invalid')
    }

    const explicitlyDisabled = ['tls', 'ssl'].some(
      (name) => uriOptions.get(name)?.toLowerCase() === 'false',
    )
    if (explicitlyDisabled) {
      throw new Error('MongoDB TLS cannot be disabled in production')
    }
    return true
  }

  return uri.startsWith('mongodb+srv://') || process.env.MONGODB_TLS === 'true'
}

async function connectMongo(uri) {
  const client = new MongoClient(uri, { tls: shouldUseTls(uri) })

  try {
    await client.connect()
    const db = client.db('poetry_site')
    const [englishCollection, hinglishMicroCollection, shayariCollection, messagesCollection, rateLimits] = [
      'english_micro',
      'hinglish_micro',
      'hinglish_shayari',
      'messages',
      'request_limits',
    ].map((name) => db.collection(name))

    await Promise.all([
      messagesCollection.createIndex({ createdAt: -1 }),
      rateLimits.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ])

    return {
      englishCollection,
      hinglishMicroCollection,
      shayariCollection,
      messagesCollection,
      rateLimits,
    }
  } catch (error) {
    await client.close().catch(() => {})
    throw error
  }
}

export async function getMongo() {
  const uri = process.env.MONGODB_URI
  if (!uri) throw new Error('MongoDB is not configured')

  if (!connectionPromise) {
    connectionPromise = connectMongo(uri).catch((error) => {
      connectionPromise = undefined
      throw error
    })
  }

  return connectionPromise
}
