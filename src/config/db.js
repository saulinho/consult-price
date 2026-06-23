const { MongoClient } = require('mongodb');

let client;
let db;

/**
 * Connects to MongoDB (cloud) using the official driver.
 * The connection is established once and reused (singleton) across the app.
 */
async function connect() {
  if (db) return db;

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI environment variable is not set');
  }

  client = new MongoClient(uri);
  await client.connect();
  db = client.db(process.env.MONGODB_DB_NAME);

  return db;
}

/**
 * Returns the connected database instance.
 * Throws if connect() has not been called yet.
 */
function getDb() {
  if (!db) {
    throw new Error('Database not initialized. Call connect() first.');
  }
  return db;
}

async function close() {
  if (client) {
    await client.close();
    client = undefined;
    db = undefined;
  }
}

module.exports = { connect, getDb, close };
