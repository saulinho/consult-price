const { getDb } = require('../config/db');

const COLLECTION = 'products';

function collection() {
  return getDb().collection(COLLECTION);
}

/**
 * Inserts a new product document into the `products` collection.
 * @param {object} product - Already-validated product data.
 * @returns {Promise<object>} The created product, including its generated _id.
 */
async function create(product) {
  const doc = { description: product.description };

  const result = await collection().insertOne(doc);
  return { _id: result.insertedId, ...doc };
}

/**
 * Returns all products from the `products` collection.
 * @returns {Promise<object[]>}
 */
async function findAll() {
  return collection().find().toArray();
}

module.exports = { create, findAll };
