const cupomModel = require('../models/cupom.model');
const { processarUrl } = require('../services/cupomService');

/**
 * POST /cupons
 * Receives { url } from the app (read off a QR code) and immediately
 * acknowledges receipt with 202. The coupon is fetched, parsed and stored
 * in the background — the app does not wait for it nor receive validation
 * errors. Failures are only logged on the server.
 */
function receber(req, res) {
  const { url } = req.body || {};

  res.status(202).json({ message: 'URL recebida' });

  const alvo = typeof url === 'string' ? url.trim() : '';
  if (!alvo) return;

  processarUrl(alvo).catch((err) => {
    if (err.code === 11000) return; // corrida de duplicidade — já existe, ok
    console.error('[cupom] falha ao processar URL:', alvo, '-', err.message);
  });
}

/**
 * GET /cupons
 * Lists all stored coupons.
 */
async function list(req, res, next) {
  try {
    const cupons = await cupomModel.findAll();
    res.status(200).json(cupons);
  } catch (err) {
    next(err);
  }
}

module.exports = { receber, list };
