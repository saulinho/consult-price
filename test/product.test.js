const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { faker } = require('@faker-js/faker');

const app = require('../src/app');
const { connect, getDb, close } = require('../src/config/db');

let mongod;

before(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.MONGODB_DB_NAME = 'test';
  await connect();
});

after(async () => {
  await close();
  await mongod.stop();
});

beforeEach(async () => {
  await getDb().collection('products').deleteMany({});
  await getDb().collection('prices').deleteMany({});
});

test('POST /products cria um produto e persiste no banco', async () => {
  const description = faker.commerce.productName();

  const res = await request(app).post('/products').send({ description });

  assert.equal(res.status, 201);
  assert.ok(res.body._id, 'deveria retornar o _id gerado');
  assert.equal(res.body.description, description);

  const stored = await getDb().collection('products').findOne({ description });
  assert.ok(stored, 'o produto deveria existir no banco');
  assert.equal(stored.description, description);
});

test('POST /products grava somente o campo description', async () => {
  const description = faker.word.words(3);

  const res = await request(app)
    .post('/products')
    .send({ description, name: 'ignorado', price: 99 });

  assert.equal(res.status, 201);

  const stored = await getDb().collection('products').findOne({ description });
  assert.deepEqual(Object.keys(stored).sort(), ['_id', 'description']);
});

test('GET /products retorna lista vazia quando não há produtos', async () => {
  const res = await request(app).get('/products');

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, []);
});

test('GET /products retorna os produtos cadastrados', async () => {
  const descriptions = [faker.commerce.productName(), faker.commerce.productName()];
  await getDb()
    .collection('products')
    .insertMany(descriptions.map((description) => ({ description })));

  const res = await request(app).get('/products');

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 2);
  assert.deepEqual(
    res.body.map((p) => p.description).sort(),
    [...descriptions].sort(),
  );
  assert.ok(res.body.every((p) => p._id));
});

test('GET /products/search exige o parâmetro description', async () => {
  const res = await request(app).get('/products/search');

  assert.equal(res.status, 400);
});

test('GET /products/search retorna 404 quando nenhum produto casa', async () => {
  await getDb().collection('products').insertOne({ description: 'ARROZ 5KG' });

  const res = await request(app).get('/products/search').query({ description: 'CAFE 500G' });

  assert.equal(res.status, 404);
});

test('GET /products/search casa descrição não normalizada e retorna preços e fornecedores', async () => {
  const { insertedId: productId } = await getDb()
    .collection('products')
    .insertOne({ description: 'ARROZ BRANCO 5KG' });

  await getDb().collection('prices').insertMany([
    {
      productId,
      fornecedor: { nome: 'Supermercado A', cnpj: '11111111000111' },
      descricao: 'ARROZ BRANCO 5KG',
      quantidade: 1,
      unidade: 'UN',
      valorUnitario: 24.9,
      valorTotal: 24.9,
      createdAt: new Date(),
    },
    {
      productId,
      fornecedor: { nome: 'Supermercado B', cnpj: '22222222000122' },
      descricao: 'ARROZ BRANCO 5KG',
      quantidade: 1,
      unidade: 'UN',
      valorUnitario: 22.5,
      valorTotal: 22.5,
      createdAt: new Date(),
    },
  ]);

  // descrição informada sem normalização (caixa baixa + espaços extras)
  const res = await request(app)
    .get('/products/search')
    .query({ description: '  arroz   branco 5kg ' });

  assert.equal(res.status, 200);
  assert.equal(res.body.product.description, 'ARROZ BRANCO 5KG');
  assert.equal(res.body.precos.length, 2);
  assert.deepEqual(
    res.body.precos.map((p) => p.fornecedor.nome).sort(),
    ['Supermercado A', 'Supermercado B'],
  );
  assert.ok(res.body.precos.every((p) => typeof p.valorUnitario === 'number'));
});

test('GET /products/search casa por tokens parciais (pao de forma -> PAO FORMA VISCONT 400G TRAD.)', async () => {
  await getDb()
    .collection('products')
    .insertMany([
      { description: 'PAO FORMA VISCONT 400G TRAD.' },
      { description: 'ARROZ BRANCO 5KG' },
    ]);

  const res = await request(app).get('/products/search').query({ description: 'pao de forma' });

  assert.equal(res.status, 200);
  assert.equal(res.body.product.description, 'PAO FORMA VISCONT 400G TRAD.');
});

test('GET /products/search ignora acentos na descrição informada', async () => {
  await getDb()
    .collection('products')
    .insertOne({ description: 'PAO FORMA VISCONT 400G TRAD.' });

  const res = await request(app).get('/products/search').query({ description: 'pão de fôrma' });

  assert.equal(res.status, 200);
  assert.equal(res.body.product.description, 'PAO FORMA VISCONT 400G TRAD.');
});
