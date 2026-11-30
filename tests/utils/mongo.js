import { MongoClient, ObjectId } from 'mongodb'

// Direct read access to the submit-backend database, for checks the API cannot
// show (such as the transactional outbox). It works from inside CDP, where the
// Portal provides MONGO_URI for the test suite. Without MONGO_URI (a laptop or
// the Compose run) `isConfigured` is false and specs skip the Mongo checks.
const MONGO_URI = process.env.MONGO_URI
const MONGO_DATABASE = 'waste-batteries-submit-backend'
const OUTBOX_COLLECTION = 'outbox'

let client

// What the driver saw for each server, so a failed connection says which host
// was unreachable and why instead of only "server selection timed out".
function describeServers(error) {
  const servers = error.reason?.servers
  if (!servers) return error.message
  return [...servers.values()]
    .map(
      (server) =>
        `${server.address}: ${server.type}${server.error ? ` (${server.error.message})` : ''}`
    )
    .join('; ')
}

async function getDb() {
  if (!client) {
    // Uses the read preference in the platform URI, as the other CDP test
    // suites do.
    const created = new MongoClient(MONGO_URI, {
      serverSelectionTimeoutMS: 15000
    })
    try {
      await created.connect()
    } catch (error) {
      await created.close()
      throw new Error(`Cannot connect to Mongo: ${describeServers(error)}`, {
        cause: error
      })
    }
    client = created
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

  // What is in the outbox, read from the primary, for a failure message when
  // the expected row cannot be found.
  async describeOutbox(schemeOrgId) {
    const db = await getDb()
    const outbox = db.collection(OUTBOX_COLLECTION, {
      readPreference: 'primary'
    })
    const [latest] = await outbox
      .find()
      .sort({ occurredAtUtc: -1 })
      .limit(1)
      .toArray()
    return {
      database: MONGO_DATABASE,
      collections: (await db.listCollections({}, { nameOnly: true }).toArray())
        .map((collection) => collection.name)
        .sort(),
      outboxRows: await outbox.countDocuments({}),
      forSchemeAsObjectId: await outbox.countDocuments({
        schemeOrgId: new ObjectId(schemeOrgId)
      }),
      forSchemeAsString: await outbox.countDocuments({ schemeOrgId }),
      forSubjectId: await outbox.countDocuments({
        subjectId: { $regex: `^${schemeOrgId}:` }
      }),
      newestRow: latest && {
        _id: latest._id,
        eventType: latest.eventType,
        occurredAtUtc: latest.occurredAtUtc,
        schemeOrgIdType: latest.schemeOrgId?.constructor?.name
      }
    }
  },

  async close() {
    if (client) {
      await client.close()
      client = undefined
    }
  }
}
