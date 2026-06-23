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
 * Looser threshold for the user-facing product search. Search optimizes for
 * recall (find the product the user means) — the opposite of normalization,
 * which optimizes for precision (never collapse two distinct products). They
 * must NOT share a threshold.
 */
const SEARCH_THRESHOLD = 0.4;

/** Short pt-BR connectors that carry no matching signal in a query. */
const STOPWORDS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'com', 'sem', 'para', 'por', 'a', 'o',
]);

/**
 * Lowercases, strips accents and collapses whitespace, so "PÃO  DE Fôrma"
 * and "pao de forma" compare equal. Used to make search accent/case-insensitive.
 * @param {string} text
 * @returns {string}
 */
function normalizeText(text) {
  return (text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits a normalized query into meaningful tokens (drops stopwords and
 * single chars), used to build a token-AND fuzzy search.
 * @param {string} text - already normalized text.
 * @returns {string[]}
 */
function tokenize(text) {
  return text
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/**
 * Searches the registered products for the best match of a free-form,
 * unnormalized description (e.g. "pao de forma" → "PAO FORMA VISCONT 400G
 * TRAD."). Never creates a product.
 *
 * Strategy: normalize (accent/case), then require every meaningful token to
 * fuzzy-match the product description (extended search, AND semantics). This
 * tolerates word order, missing size/brand tokens and small typos, which a
 * whole-string match against the strict normalization threshold does not. If
 * the query has no usable tokens, falls back to a plain fuzzy match.
 *
 * @param {string} descricao - Free-form/unnormalized description.
 * @returns {Promise<object|null>} The matched product, or null if none.
 */
async function searchProduct(descricao) {
  const normalized = normalizeText(descricao);
  if (!normalized) return null;

  const products = await productModel.findAll();
  if (products.length === 0) return null;

  // Index a normalized copy of each description, keeping a ref to the original.
  const entries = products.map((p) => ({ ref: p, text: normalizeText(p.description) }));

  const tokens = tokenize(normalized);
  const useExtended = tokens.length > 0;

  const fuse = new Fuse(entries, {
    keys: ['text'],
    threshold: SEARCH_THRESHOLD,
    ignoreLocation: true,
    useExtendedSearch: useExtended,
  });

  // Extended search: "'pao 'forma" → each token must fuzzy-match (AND).
  const query = useExtended ? tokens.map((t) => `'${t}`).join(' ') : normalized;

  const [best] = fuse.search(query);
  return best ? best.item.ref : null;
}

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

module.exports = {
  searchProduct,
  normalizeProduct,
  normalizeText,
  tokenize,
  THRESHOLD,
  SEARCH_THRESHOLD,
};
