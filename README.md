# consult-price

API HTTP para cadastro de produtos e processamento de cupons fiscais eletrônicos (NFC-e MG). Um app mobile lê o QR code da nota e envia a URL para a API, que faz o scraping do cupom em segundo plano e armazena os dados.

Construída com **Express 5**, **MongoDB** (driver oficial, sem ODM) e arquitetura **MVC**.

## Requisitos

- Node.js (CommonJS)
- Uma instância MongoDB acessível (ex.: MongoDB Atlas)

## Instalação

```bash
npm install
```

## Configuração

Copie o arquivo de exemplo e preencha com suas credenciais:

```bash
cp .env.example .env
```

Variáveis de ambiente:

| Variável          | Descrição                                    | Exemplo                  |
| ----------------- | -------------------------------------------- | ------------------------ |
| `MONGODB_URI`     | String de conexão do MongoDB (não commitar)  | `mongodb+srv://...`      |
| `MONGODB_DB_NAME` | Nome do banco                                | `consult-price`          |
| `PORT`            | Porta do servidor HTTP                       | `3000`                   |

## Subir o servidor

```bash
npm start        # ou: node index.js
```

O `index.js` carrega o `.env`, conecta ao MongoDB e então inicia o servidor HTTP (com graceful shutdown). Por padrão, sobe em `http://localhost:3000`.

Verifique se está no ar:

```bash
curl http://localhost:3000/health
# { "status": "ok" }
```

## Endpoints

Base URL: `http://localhost:3000`

### Produtos

#### `POST /products`

Cria um produto.

```bash
curl -X POST http://localhost:3000/products \
  -H "Content-Type: application/json" \
  -d '{ "description": "Arroz 5kg" }'
```

#### `GET /products`

Lista os produtos.

```bash
curl http://localhost:3000/products
```

### Cupons

#### `POST /cupons`

Recebe a URL do QR code de uma NFC-e MG. **Fire-and-forget**: a API sempre responde `202 { "message": "URL recebida" }` e processa o cupom em segundo plano (scraping → dedup por `chaveAcesso` → persistência). Erros de validação **não** são retornados ao cliente, apenas logados no servidor.

```bash
curl -X POST http://localhost:3000/cupons \
  -H "Content-Type: application/json" \
  -d '{ "url": "https://portalsped.fazenda.mg.gov.br/portalnfce/sistema/qrcode.xhtml?p=..." }'
```

#### `GET /cupons`

Lista os cupons armazenados, do mais recente para o mais antigo.

```bash
curl http://localhost:3000/cupons
```

### Health check

#### `GET /health`

```bash
curl http://localhost:3000/health
# { "status": "ok" }
```

## Testes

Os testes usam o runner nativo do Node (`node:test`), `supertest` para exercitar as rotas e `mongodb-memory-server` para um MongoDB em memória (nenhum banco real é necessário).

```bash
npm test                       # roda toda a suíte
node --test test/product.test.js   # roda um único arquivo
```

> O processamento de cupons é testado através de `cupomService.processarUrl(url)` (que é awaitable), e não pela rota — a rota apenas confirma o recebimento.
