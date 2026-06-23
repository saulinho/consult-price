const { getDb } = require('../config/db');

const COLLECTION = 'cupons';

function collection() {
  return getDb().collection(COLLECTION);
}

/**
 * Inserts a parsed coupon document into the `cupons` collection.
 * @param {object} cupom - Structured coupon data.
 * @returns {Promise<object>} The created coupon, including its generated _id.
 */
async function create(cupom) {
  const doc = { ...cupom, createdAt: new Date() };

  const result = await collection().insertOne(doc);
  return { _id: result.insertedId, ...doc };
}

/**
 * Returns all coupons, newest first.
 * @returns {Promise<object[]>}
 */
async function findAll() {
  return collection().find().sort({ createdAt: -1 }).toArray();
}

/**
 * Finds a coupon by its access key.
 * @param {string} chaveAcesso
 * @returns {Promise<object|null>}
 */
async function findByChave(chaveAcesso) {
  return collection().findOne({ chaveAcesso });
}

/** Ensures a unique index on `chaveAcesso` so duplicates can't be persisted. */
async function ensureIndexes() {
  await collection().createIndex({ chaveAcesso: 1 }, { unique: true });
}

module.exports = { create, findAll, findByChave, ensureIndexes };
