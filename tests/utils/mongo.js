import { MongoClient, ObjectId } from 'mongodb'

// Direct read access to the submit-backend database, for checks the API cannot
// show (such as the transactional outbox). It works from inside CDP, where the
// Portal provides MONGO_URI for the test suite. Without MONGO_URI (a laptop or
// the Compose run) `isConfigured` is false and specs skip the Mongo checks.
const MONGO_URI = process.env.MONGO_URI
const MONGO_DATABASE = 'waste-batteries-submit-backend'
const OUTBOX_COLLECTION = 'outbox'

let client

async function getDb() {
  if (!client) {
    // The platform URI asks for secondaryPreferred. The outbox check reads a
    // row written moments ago, so it must read from the primary.
    client = new MongoClient(MONGO_URI, { readPreference: 'primary' })
    await client.connect()
  }
  return client.db(MONGO_DATABASE)
}

export const Mongo = {
  isConfigured: Boolean(MONGO_URI),

  // Every outbox event written for a scheme, oldest first. schemeOrgId is
  // stored as an ObjectId.
  async findOutboxEvents(schemeOrgId) {
    const db = await getDb()
    return db
      .collection(OUTBOX_COLLECTION)
      .find({ schemeOrgId: new ObjectId(schemeOrgId) })
      .sort({ occurredAtUtc: 1 })
      .toArray()
  },

  async close() {
    if (client) {
      await client.close()
      client = undefined
    }
  }
}
