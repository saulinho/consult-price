const productModel = require('../models/product.model');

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

module.exports = { create, list };
