const productModel = require('../models/product.model');
const priceModel = require('../models/price.model');
const { searchProduct } = require('../services/productNormalizer');

/**
 * POST /products
 * Creates a new product.
 */
async function create(req, res, next) {
  try {
    const product = await productModel.create(req.body);
    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /products
 * Lists all products.
 */
async function list(req, res, next) {
  try {
    const products = await productModel.findAll();
    res.status(200).json(products);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /products/search?description=...
 * Fuzzy-matches a free-form (unnormalized) description against the registered
 * products and, if one matches, returns it along with its price history
 * (prices + suppliers) collected from coupons.
 */
async function consult(req, res, next) {
  try {
    const description = (req.query.description || '').trim();
    if (!description) {
      return res
        .status(400)
        .json({ message: 'Parâmetro "description" é obrigatório' });
    }

    const product = await searchProduct(description);
    if (!product) {
      return res.status(404).json({ message: 'Produto não encontrado' });
    }

    const prices = await priceModel.findByProduct(product._id);

    const precos = prices.map((p) => ({
      fornecedor: p.fornecedor,
      descricao: p.descricao,
      quantidade: p.quantidade,
      unidade: p.unidade,
      valorUnitario: p.valorUnitario,
      valorTotal: p.valorTotal,
      data: p.createdAt,
    }));

    res.status(200).json({ product, precos });
  } catch (err) {
    next(err);
  }
}

module.exports = { create, list, consult };
