const { getDb } = require('../config/db');

const COLLECTION = 'prices';

function collection() {
  return getDb().collection(COLLECTION);
}

/**
 * Inserts price records (one per coupon item) into the `prices` collection.
 * @param {object[]} prices - Price documents (already normalized/prepared).
 * @returns {Promise<object[]>} The created records, each including its `_id`.
 */
async function createMany(prices) {
  if (!prices.length) return [];

  const result = await collection().insertMany(prices);
  return prices.map((doc, i) => ({ _id: result.insertedIds[i], ...doc }));
}

/**
 * Returns all price records of a coupon (by access key).
 * @param {string} chaveAcesso
 * @returns {Promise<object[]>}
 */
async function findByChave(chaveAcesso) {
  return collection().find({ chaveAcesso }).toArray();
}

/**
 * Returns the price history of a product across coupons/suppliers, newest first.
 * @param {import('mongodb').ObjectId} productId
 * @returns {Promise<object[]>}
 */
async function findByProduct(productId) {
  return collection().find({ productId }).sort({ createdAt: -1 }).toArray();
}

/** Indexes to speed up lookups by coupon and by normalized product. */
async function ensureIndexes() {
  await collection().createIndex({ chaveAcesso: 1 });
  await collection().createIndex({ productId: 1 });
}

module.exports = { createMany, findByChave, findByProduct, ensureIndexes };
