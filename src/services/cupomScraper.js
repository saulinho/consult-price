const cheerio = require('cheerio');

/**
 * Parses a Brazilian monetary/quantity string into a Number.
 * Handles both "R$ 1.234,56" (comma decimal) and "124.10" (dot decimal).
 * @param {string} text
 * @returns {number|null}
 */
function parseAmount(text) {
  if (!text) return null;
  let s = text.replace(/R\$/g, '').replace(/[^\d.,]/g, '').trim();
  if (s === '') return null;

  if (s.includes('.') && s.includes(',')) {
    // 1.234,56 -> dots are thousands separators, comma is decimal
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    // 7,99 -> comma is decimal
    s = s.replace(',', '.');
  }
  // only dots (e.g. "124.10") or plain digits are left as-is

  const n = parseFloat(s);
  return Number.isNaN(n) ? null : n;
}

/** Collapses whitespace and trims a string. */
function clean(text) {
  return (text || '').replace(/\s+/g, ' ').trim();
}

/** The QR-code param embeds the 44-digit access key as its first segment. */
function extractChaveAcesso(url) {
  try {
    const p = new URL(url).searchParams.get('p');
    return p ? p.split('|')[0] : null;
  } catch {
    return null;
  }
}

/**
 * Validates the NFC-e QR-code URL before fetching.
 *
 * The SEFAZ-MG portal keys off the access key (first `|`-segment of the `p`
 * param) and silently ignores trailing garbage, so a tampered URL still
 * returns HTTP 200. We must validate the `p` param ourselves:
 *  - `chave`: exactly 44 digits (first segment)
 *  - `hash`:  exactly 40 hex chars / SHA-1 (last segment)
 *
 * @param {string} url
 * @returns {{ chave: string, hash: string }}
 * @throws {Error} with `.status = 400` when the URL/param is malformed.
 */
function parseQrParam(url) {
  let p;
  try {
    p = new URL(url).searchParams.get('p');
  } catch {
    p = null;
  }

  const fail = (message) => {
    const err = new Error(message);
    err.status = 400;
    throw err;
  };

  if (!p) fail('URL inválida: parâmetro "p" do QR Code não encontrado');

  const parts = p.split('|');
  const chave = parts[0];
  const hash = parts[parts.length - 1];

  if (!/^\d{44}$/.test(chave)) fail('URL inválida: chave de acesso deve conter 44 dígitos');
  if (parts.length < 2 || !/^[0-9A-Fa-f]{40}$/.test(hash)) {
    fail('URL inválida: hash do QR Code malformado');
  }

  return { chave, hash };
}

function parseEmitente($) {
  const razaoSocial = clean($('thead b').first().text());

  const headerCells = $('table.table.text-center tbody td');
  const infoText = $(headerCells.get(0)).text();
  const endereco = clean($(headerCells.get(1)).text());

  const cnpj = (infoText.match(/CNPJ:\s*([\d./-]+)/) || [])[1];
  const inscricaoEstadual = (infoText.match(/Inscri[çc][ãa]o Estadual:\s*(\d+)/) || [])[1];
  const uf = (endereco.match(/,\s*([A-Z]{2})$/) || [])[1] || null;

  return {
    razaoSocial,
    cnpj: cnpj ? cnpj.replace(/\D/g, '') : null,
    inscricaoEstadual: inscricaoEstadual || null,
    endereco: endereco || null,
    uf,
  };
}

function parseItens($) {
  const itens = [];

  $('#myTable tr').each((_, tr) => {
    const tds = $(tr).find('td');
    if (tds.length < 4) return;

    const produtoCell = $(tds.get(0));
    const descricao = clean(produtoCell.find('h7').text());
    const codigo = (produtoCell.text().match(/C[óo]digo:\s*(\w+)/) || [])[1] || null;
    const quantidade = parseAmount($(tds.get(1)).text());
    const unidade = clean(($(tds.get(2)).text().split(':')[1] || ''));
    const valorTotal = parseAmount($(tds.get(3)).text());

    itens.push({ codigo, descricao, quantidade, unidade, valorTotal });
  });

  return itens;
}

function parseTotais($) {
  const totais = {
    quantidadeItens: null,
    valorTotal: null,
    valorPago: null,
    formaPagamento: null,
  };

  $('.row').each((_, el) => {
    const strongs = $(el).find('strong');
    if (strongs.length < 2) return;

    const label = clean($(strongs.get(0)).text()).toLowerCase();
    const value = clean($(strongs.get(1)).text());

    if (label.startsWith('qtde total')) totais.quantidadeItens = parseInt(value, 10);
    else if (label.startsWith('valor total')) totais.valorTotal = parseAmount(value);
    else if (label.startsWith('valor pago')) totais.valorPago = parseAmount(value);
    else if (label.startsWith('forma de pagamento')) totais.formaPagamento = value;
  });

  return totais;
}

/** Finds the first table whose header includes `headerText` and returns its first data row's cells. */
function findRowByHeader($, headerText) {
  let cells = null;
  const target = headerText.toLowerCase();

  $('table').each((_, table) => {
    const headers = $(table)
      .find('thead th')
      .map((__, th) => clean($(th).text()).toLowerCase())
      .get();

    if (headers.some((h) => h.includes(target))) {
      cells = $(table)
        .find('tbody tr')
        .first()
        .find('td')
        .map((__, td) => clean($(td).text()))
        .get();
      return false; // stop iterating
    }
    return undefined;
  });

  return cells;
}

function parseNota($) {
  const geral = findRowByHeader($, 'modelo') || [];
  const icms = findRowByHeader($, 'valor icms') || [];
  const protocolo = findRowByHeader($, 'protocolo') || [];

  return {
    modelo: geral[0] || null,
    serie: geral[1] || null,
    numero: geral[2] || null,
    dataEmissao: geral[3] || null,
    valorTotalServico: parseAmount(icms[0]),
    baseCalculoIcms: parseAmount(icms[1]),
    valorIcms: parseAmount(icms[2]),
    protocolo: protocolo[0] || null,
  };
}

/**
 * The SEFAZ-MG portal returns HTTP 200 with an empty page for a valid-format
 * but non-existent access key. A real coupon always has items, an issuer name
 * and a protocol — so the absence of all three means the coupon doesn't exist.
 * @param {object} cupom
 * @returns {boolean}
 */
function isCupomVazio(cupom) {
  return (
    cupom.itens.length === 0 &&
    !cupom.emitente.razaoSocial &&
    !cupom.nota.protocolo
  );
}

/**
 * Parses the raw NFC-e (MG) HTML into a structured coupon object.
 * @param {string} html
 * @param {string} [url] - original URL, used to extract the access key.
 */
function parseCupomHtml(html, url) {
  const $ = cheerio.load(html);

  return {
    url: url || null,
    chaveAcesso: extractChaveAcesso(url),
    emitente: parseEmitente($),
    itens: parseItens($),
    totais: parseTotais($),
    nota: parseNota($),
  };
}

/**
 * Fetches an NFC-e (MG) coupon page and parses it into a structured object.
 * @param {string} url
 * @returns {Promise<object>}
 */
async function scrapeCupom(url) {
  parseQrParam(url); // rejects tampered/malformed URLs (throws 400) before fetching

  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; consult-price/1.0)' },
    });
  } catch (cause) {
    // Network-level failure (DNS not resolved, connection refused, timeout, etc.)
    const err = new Error('Não foi possível acessar a URL do cupom', { cause });
    err.status = 502;
    throw err;
  }

  if (!res.ok) {
    const err = new Error(`Falha ao buscar a página do cupom (HTTP ${res.status})`);
    err.status = 502;
    throw err;
  }

  const html = await res.text();
  const cupom = parseCupomHtml(html, url);

  if (isCupomVazio(cupom)) {
    const err = new Error('Cupom inexistente ou não encontrado na SEFAZ');
    err.status = 404;
    throw err;
  }

  return cupom;
}

module.exports = { scrapeCupom, parseCupomHtml, parseAmount, parseQrParam, isCupomVazio };
