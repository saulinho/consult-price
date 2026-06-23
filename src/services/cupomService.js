const cupomModel = require('../models/cupom.model');
const priceModel = require('../models/price.model');
const { scrapeCupom } = require('./cupomScraper');
const { normalizeProduct } = require('./productNormalizer');

/** Rounds a number to 2 decimal places (currency), or null if not finite. */
function round2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/**
 * Walks the coupon items, normalizes each item's product via fuse.js and
 * persists one price record per item into the `prices` collection, each linked
 * to its normalized product and tagged with the supplier (emitente). Runs
 * sequentially so a product created for one item is reused by later items with
 * the same description.
 *
 * @param {object} cupom - The persisted coupon (with `chaveAcesso`, `emitente`
 *   and `itens`).
 * @returns {Promise<object[]>} The created price documents.
 */
async function persistirPrecos(cupom) {
  const fornecedor = {
    nome: cupom.emitente.razaoSocial,
    cnpj: cupom.emitente.cnpj,
  };

  const docs = [];

  for (const item of cupom.itens) {
    const produto = await normalizeProduct(item.descricao);

    docs.push({
      chaveAcesso: cupom.chaveAcesso,
      productId: produto ? produto._id : null,
      fornecedor,
      codigo: item.codigo,
      descricao: item.descricao,
      quantidade: item.quantidade,
      unidade: item.unidade,
      valorTotal: item.valorTotal,
      valorUnitario:
        item.quantidade ? round2(item.valorTotal / item.quantidade) : null,
      createdAt: new Date(),
    });
  }

  return priceModel.createMany(docs);
}

/**
 * Processes a coupon URL: fetches + parses it, skips if already stored
 * (by access key) and otherwise persists the coupon and its (normalized) items.
 *
 * Throws on invalid/unreachable/non-existent coupons (status 400/404/502).
 * Callers in the HTTP layer run this in the background and only log failures —
 * the client just gets an acknowledgement that the URL was received.
 *
 * @param {string} url
 * @returns {Promise<object>} the stored (or already-existing) coupon.
 */
async function processarUrl(url) {
  const cupom = await scrapeCupom(url);

  const existing = await cupomModel.findByChave(cupom.chaveAcesso);
  if (existing) return existing;

  const saved = await cupomModel.create(cupom);
  await persistirPrecos(saved);

  return saved;
}

module.exports = { processarUrl, persistirPrecos };
