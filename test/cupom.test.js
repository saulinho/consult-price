const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../src/app');
const { connect, getDb, close } = require('../src/config/db');
const { parseCupomHtml } = require('../src/services/cupomScraper');
const { processarUrl } = require('../src/services/cupomService');
const cupomModel = require('../src/models/cupom.model');
const priceModel = require('../src/models/price.model');

const FIXTURE_HTML = fs.readFileSync(path.join(__dirname, 'fixtures', 'cupom.html'), 'utf8');
const FIXTURE_HTML_VAZIO = fs.readFileSync(
  path.join(__dirname, 'fixtures', 'cupom_inexistente.html'),
  'utf8',
);
const CUPOM_URL =
  'https://portalsped.fazenda.mg.gov.br/portalnfce/sistema/qrcode.xhtml?p=31260621253729001979650140000347721508645310|2|1|1|AADC0094A98025BF097CE69145C4C0834245C836';

const mockFetchHtml = (t, html, init = { ok: true, status: 200 }) =>
  t.mock.method(globalThis, 'fetch', async () => ({ ...init, text: async () => html }));

let mongod;

before(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.MONGODB_DB_NAME = 'test';
  await connect();
  await cupomModel.ensureIndexes();
  await priceModel.ensureIndexes();
});

after(async () => {
  await close();
  await mongod.stop();
});

beforeEach(async () => {
  await getDb().collection('cupons').deleteMany({});
  await getDb().collection('prices').deleteMany({});
  await getDb().collection('products').deleteMany({});
});

// --- Unit: parser ---------------------------------------------------------

test('parseCupomHtml extrai emitente, chave, itens, totais e nota', () => {
  const cupom = parseCupomHtml(FIXTURE_HTML, CUPOM_URL);

  assert.equal(cupom.chaveAcesso, '31260621253729001979650140000347721508645310');
  assert.deepEqual(cupom.emitente, {
    razaoSocial: 'CASA RENA S/A',
    cnpj: '21253729001979',
    inscricaoEstadual: '3381236731731',
    endereco: 'AV. ARGENTINA, 270, CENTRO, 3147105 - PARA DE MINAS, MG',
    uf: 'MG',
  });

  assert.equal(cupom.itens.length, 15);
  assert.deepEqual(cupom.itens[0], {
    codigo: '5173',
    descricao: 'SUCO D VALLE MA+S 1L',
    quantidade: 1,
    unidade: 'TP',
    valorTotal: 7.99,
  });

  assert.deepEqual(cupom.totais, {
    quantidadeItens: 15,
    valorTotal: 124.1,
    valorPago: 124.1,
    formaPagamento: '03 - Cartão de Crédito',
  });

  assert.equal(cupom.nota.modelo, '65');
  assert.equal(cupom.nota.numero, '34772');
  assert.equal(cupom.nota.protocolo, '131261212765365');
  assert.equal(cupom.nota.valorIcms, 0.28);
});

// --- Route: apenas confirma o recebimento (fire-and-forget) ----------------

test('POST /cupons responde 202 confirmando o recebimento da URL', async (t) => {
  // silencia o log de background e evita rede caso o processamento dispare
  t.mock.method(console, 'error', () => {});
  mockFetchHtml(t, FIXTURE_HTML_VAZIO);

  const res = await request(app).post('/cupons').send({ url: CUPOM_URL });

  assert.equal(res.status, 202);
  assert.match(res.body.message, /recebid/i);
});

test('POST /cupons responde 202 mesmo sem url (app só recebe confirmação)', async () => {
  const res = await request(app).post('/cupons').send({});

  assert.equal(res.status, 202);
});

// --- Service: processarUrl faz scrape + dedup + persistência ----------------

test('processarUrl lê o HTML, gera o JSON e persiste em cupons', async (t) => {
  mockFetchHtml(t, FIXTURE_HTML);

  const saved = await processarUrl(CUPOM_URL);

  assert.ok(saved._id);
  assert.equal(saved.chaveAcesso, '31260621253729001979650140000347721508645310');
  assert.equal(saved.itens.length, 15);

  const stored = await getDb()
    .collection('cupons')
    .findOne({ chaveAcesso: saved.chaveAcesso });
  assert.ok(stored);
  assert.equal(stored.emitente.razaoSocial, 'CASA RENA S/A');
});

test('processarUrl persiste um preço por item na collection prices, ligado a um produto', async (t) => {
  mockFetchHtml(t, FIXTURE_HTML);

  const saved = await processarUrl(CUPOM_URL);

  const prices = await priceModel.findByChave(saved.chaveAcesso);
  assert.equal(prices.length, 15, 'um documento de preço por item do cupom');

  const primeiro = prices.find((p) => p.descricao === 'SUCO D VALLE MA+S 1L');
  assert.ok(primeiro);
  assert.ok(primeiro.productId, 'preço normalizado deve referenciar um produto');
  assert.equal(primeiro.valorTotal, 7.99);
  assert.equal(primeiro.valorUnitario, 7.99); // quantidade 1
  assert.equal(primeiro.codigo, '5173');
  assert.deepEqual(primeiro.fornecedor, { nome: 'CASA RENA S/A', cnpj: '21253729001979' });

  // Normalização criou produtos. O cupom tem "POMAROLA 300G SACHET" repetido,
  // que deve colapsar num único produto -> menos produtos do que itens.
  const products = await getDb().collection('products').find().toArray();
  assert.ok(products.length >= 1 && products.length < prices.length);

  const pomarola = prices.filter((p) => p.descricao === 'POMAROLA 300G SACHET');
  assert.equal(pomarola.length, 2, 'fixture tem o item repetido');
  assert.deepEqual(
    pomarola[0].productId,
    pomarola[1].productId,
    'descrições idênticas devem apontar para o mesmo produto',
  );
});

test('normalização reusa o mesmo produto para descrições quase idênticas', async (t) => {
  // Segundo cupom: outra chave, mesma loja, 1 descrição levemente alterada
  // (espaço extra). Um único mock decide o HTML pela URL para não empilhar
  // mocks de fetch (a restauração vazaria o primeiro mock).
  const outraChave = '31260621253729001979650140000347721508640000';
  const url2 = CUPOM_URL.replace('31260621253729001979650140000347721508645310', outraChave);
  const htmlVariante = FIXTURE_HTML
    .replace(/31260621253729001979650140000347721508645310/g, outraChave)
    .replace('SUCO D VALLE MA+S 1L', 'SUCO D VALLE MA+S 1L ');

  t.mock.method(globalThis, 'fetch', async (u) => ({
    ok: true,
    status: 200,
    text: async () => (u === url2 ? htmlVariante : FIXTURE_HTML),
  }));

  await processarUrl(CUPOM_URL);
  const productsApos1 = await getDb().collection('products').countDocuments();

  await processarUrl(url2);
  const productsApos2 = await getDb().collection('products').countDocuments();

  assert.equal(
    productsApos2,
    productsApos1,
    'descrições equivalentes não devem criar produtos novos',
  );
});

test('processarUrl não duplica uma chave já cadastrada', async (t) => {
  mockFetchHtml(t, FIXTURE_HTML);

  await processarUrl(CUPOM_URL);
  await processarUrl(CUPOM_URL);

  const count = await getDb().collection('cupons').countDocuments();
  assert.equal(count, 1, 'não deve duplicar o cupom');
});

test('processarUrl rejeita (404) e não salva quando a chave não existe', async (t) => {
  mockFetchHtml(t, FIXTURE_HTML_VAZIO);

  await assert.rejects(processarUrl(CUPOM_URL), (err) => {
    assert.equal(err.status, 404);
    return true;
  });

  const count = await getDb().collection('cupons').countDocuments();
  assert.equal(count, 0, 'não deve salvar cupom inexistente');
});

test('processarUrl rejeita (400) URL adulterada sem buscar a página', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('fetch não deveria ser chamado');
  });

  await assert.rejects(processarUrl(`${CUPOM_URL}XYZABC`), (err) => {
    assert.equal(err.status, 400);
    return true;
  });
  assert.equal(fetchMock.mock.callCount(), 0, 'não deve buscar URL inválida');
});

test('processarUrl rejeita (502) quando a página responde com erro HTTP', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 404 }));

  await assert.rejects(processarUrl(CUPOM_URL), (err) => {
    assert.equal(err.status, 502);
    return true;
  });
});

test('processarUrl rejeita (502) quando o domínio não resolve', async () => {
  const unreachableUrl = CUPOM_URL.replace(
    'portalsped.fazenda.mg.gov.br',
    'dominio-que-nao-existe-xyz123.invalid',
  );

  await assert.rejects(processarUrl(unreachableUrl), (err) => {
    assert.equal(err.status, 502);
    assert.doesNotMatch(err.message, /fetch failed/i);
    return true;
  });
});

// --- GET /cupons -----------------------------------------------------------

test('GET /cupons retorna lista vazia quando não há cupons', async () => {
  const res = await request(app).get('/cupons');

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, []);
});

test('GET /cupons retorna os cupons salvos, mais recentes primeiro', async () => {
  const collection = getDb().collection('cupons');
  await collection.insertMany([
    { chaveAcesso: 'antigo', createdAt: new Date('2026-01-01') },
    { chaveAcesso: 'recente', createdAt: new Date('2026-06-01') },
  ]);

  const res = await request(app).get('/cupons');

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 2);
  assert.deepEqual(
    res.body.map((c) => c.chaveAcesso),
    ['recente', 'antigo'],
  );
});
