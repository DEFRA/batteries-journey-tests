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

  // What the outbox looks like from this connection and from the primary, for
  // a failure message when the expected row cannot be found. The primary reads
  // are tried separately, since the primary may not be reachable from here.
  async describeOutbox(schemeOrgId) {
    const db = await getDb()
    const query = { schemeOrgId: new ObjectId(schemeOrgId) }
    const attempt = async (read) => {
      try {
        return await read()
      } catch (error) {
        return `failed: ${error.message}`
      }
    }
    const hello = await attempt(async () => {
      const { me, setName, isWritablePrimary, secondary, primary, hosts } =
        await db.command({ hello: 1 })
      return { me, setName, isWritablePrimary, secondary, primary, hosts }
    })
    const here = db.collection(OUTBOX_COLLECTION)
    const primary = db.collection(OUTBOX_COLLECTION, {
      readPreference: 'primary'
    })
    return {
      database: MONGO_DATABASE,
      connectedTo: hello,
      collections: await attempt(async () =>
        (await db.listCollections({}, { nameOnly: true }).toArray())
          .map((collection) => collection.name)
          .sort()
      ),
      thisConnection: {
        outboxRows: await attempt(() => here.countDocuments({})),
        forScheme: await attempt(() => here.countDocuments(query))
      },
      primary: {
        outboxRows: await attempt(() => primary.countDocuments({})),
        forScheme: await attempt(() => primary.countDocuments(query)),
        forSchemeAsString: await attempt(() =>
          primary.countDocuments({ schemeOrgId })
        )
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
