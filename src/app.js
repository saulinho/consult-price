const express = require('express');
const productRoutes = require('./routes/product.routes');
const cupomRoutes = require('./routes/cupom.routes');
const { notFound, errorHandler } = require('./middlewares/errorHandler');

const app = express();

app.use(express.json());

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.use('/products', productRoutes);
app.use('/cupons', cupomRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
