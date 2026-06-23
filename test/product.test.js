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
