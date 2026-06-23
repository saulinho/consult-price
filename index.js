require('dotenv').config();

const app = require('./src/app');
const { connect, close } = require('./src/config/db');
const cupomModel = require('./src/models/cupom.model');
const priceModel = require('./src/models/price.model');

const PORT = process.env.PORT || 3000;

async function start() {
  try {
    await connect();
    console.log('Connected to MongoDB');

    await cupomModel.ensureIndexes();
    await priceModel.ensureIndexes();

    const server = app.listen(PORT, () => {
      console.log(`Server listening on port ${PORT}`);
    });

    const shutdown = async () => {
      server.close();
      await close();
      process.exit(0);
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();
