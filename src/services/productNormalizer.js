const Fuse = require('fuse.js');
const productModel = require('../models/product.model');

/**
 * Fuse.js score threshold (0 = exact match, 1 = match anything). Coupon item
 * descriptions are short and noisy: we keep it strict so only near-identical
 * descriptions (extra spaces, small typos) collapse, while distinct products
 * that merely share a prefix ("AGUA MINERAL SAO L" vs "AGUA MINERAL MINALBA")
 * or a size variant ("ARROZ 1KG" vs "ARROZ 5KG") stay separate.
 */
const THRESHOLD = 0.2;

/**
 * Normalizes a coupon item description into a canonical `products` document.
 *
 * It fuzzy-matches the description against the existing products with fuse.js:
 * the best match below {@link THRESHOLD} is reused; otherwise a new product is
 * created. This lets the same physical product, written slightly differently
 * across coupons/stores, resolve to a single product for price tracking.
 *
 * Call sequentially when normalizing a batch so a product created for one item
 * is visible to the next (it re-reads `products` on every call).
 *
 * @param {string} descricao - Raw description from the coupon item.
 * @returns {Promise<object|null>} The matched/created product, or null if blank.
 */
async function normalizeProduct(descricao) {
  const description = (descricao || '').replace(/\s+/g, ' ').trim();
  if (!description) return null;

  const products = await productModel.findAll();

  if (products.length > 0) {
    const fuse = new Fuse(products, {
      keys: ['description'],
      threshold: THRESHOLD,
      ignoreLocation: true,
    });

    const [best] = fuse.search(description);
    if (best) return best.item;
  }

  return productModel.create({ description });
}

module.exports = { normalizeProduct, THRESHOLD };
