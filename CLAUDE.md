# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Layout

- `index.js` (root) — loads env via `dotenv`, connects to MongoDB, then starts the HTTP server; handles graceful shutdown.
- `src/app.js` — builds the Express app (JSON body parsing, route mounting, error handling).
- `src/config/db.js` — singleton MongoDB connection (`connect`/`getDb`/`close`).
- `src/routes/` — route definitions (e.g. `product.routes.js`).
- `src/controllers/` — request/response handling, delegates to models.
- `src/models/` — data access against MongoDB collections (e.g. `product.model.js` → `products`, `cupom.model.js` → `cupons`).
- `src/services/` — domain logic outside the HTTP layer (e.g. `cupomScraper.js`: fetches + parses NFC-e MG coupon HTML with `cheerio`).
- `src/middlewares/` — `errorHandler.js` (`notFound` + centralized error handler).

Env vars (see `.env.example`): `MONGODB_URI`, `MONGODB_DB_NAME`, `PORT`.

### Endpoints

- `POST /products` / `GET /products` — create/list products (`products` collection; products hold only `description`).
- `POST /cupons` — body `{ "url": "<NFC-e MG qrcode URL>" }`. **Fire-and-forget**: the API is consumed by a mobile app that just reads the QR code and posts the URL, so the controller (`cupom.controller.receber`) **always responds `202 { message: "URL recebida" }`** and processes the coupon in the background. The app never receives validation errors; failures are only logged server-side. (MVP choice — a real job/queue comes later.)
- The background work lives in `cupomService.processarUrl(url)`: scrape → dedup by `chaveAcesso` (skip if already stored) → persist. It throws `400`/`404`/`502` on bad/non-existent/unreachable coupons (see below), which the controller catches and logs. **Test the coupon behavior through `processarUrl` (awaitable), not the route** (the route only acknowledges receipt).
  - `chaveAcesso` (44 digits) is taken from the `p` query param's first `|`-segment.
  - A unique index on `cupons.chaveAcesso` enforces dedup even under races (`processarUrl` skips existing; `11000` duplicate-key errors are also tolerated). Created at startup via `cupomModel.ensureIndexes()` (tests call it in their `before` hook).
  - **404 (non-existent):** SEFAZ-MG returns HTTP 200 with an empty page for a well-formed but non-existent key, so `scrapeCupom` rejects coupons where `isCupomVazio` is true (no items, no issuer name, no protocol).
  - **400 (tampered URL):** the portal ignores trailing garbage in `p` (still returns 200), so `scrapeCupom` validates first via `parseQrParam` (first segment = 44-digit `chave`, last segment = 40-hex-char `hash`) before any fetch.
  - **502 (unreachable):** network failures and non-OK HTTP responses are wrapped with a clean message (no leaked `fetch failed`).
- `GET /cupons` — lists stored coupons, newest first (`createdAt` desc).
- Coupon scraping splits **fetch** (`scrapeCupom`) from **parse** (`parseCupomHtml`) so parsing is testable from an HTML fixture without network access. Amounts are parsed by `parseAmount`, which handles both `R$ 1.234,56` (comma decimal) and `124.10` (dot decimal).

## Architecture conventions

- This project is an **HTTP API** built with the **MVC pattern**.
- All application source code lives under `src/`, organized by MVC role — e.g. `src/models/`, `src/controllers/`, `src/routes/` (and supporting folders like `src/services/`, `src/middlewares/` as needed). Do not place application code at the repository root.
- The entry point `index.js` stays at the root and bootstraps the app from `src/`.
- **Database**: MongoDB, hosted in the cloud (e.g. MongoDB Atlas). The connection string must come from an environment variable (do not hardcode credentials).
- **Database access**: use the official **`mongodb`** Node.js driver directly. Do **not** use Mongoose or any other ODM.

## Project setup

- **Runtime/module system**: Node.js, CommonJS (`"type": "commonjs"` in `package.json`).
- **Entry point**: `index.js`.
- **Framework**: Express 5 (`express@^5.2.1`); MongoDB via the `mongodb` driver; config via `dotenv`.

## Commands

- Install dependencies: `npm install`
- Run the app: `npm start` (or `node index.js`) — requires a `.env` (copy from `.env.example`)
- Run tests: `npm test` (runs `node --test`)
- Run a single test file: `node --test test/product.test.js`

## Testing

- Runner: Node's built-in **`node:test`** + `node:assert/strict`. Test files live in `test/`.
- HTTP routes are exercised with **`supertest`** against the exported `src/app.js` (no real server).
- The database is a **`mongodb-memory-server`** instance started in a `before` hook; the test sets `MONGODB_URI`/`MONGODB_DB_NAME` then calls `connect()`. Collections are cleared in `beforeEach`.
- Test data (e.g. `description`) is generated with **`@faker-js/faker`** (the maintained package — not the deprecated `faker`).

## Notes

- This is **not** a git repository yet. Run `git init` before committing.
- Express 5 differs from Express 4 in several ways (e.g. stricter path-matching/`path-to-regexp` syntax, promise rejection handling in middleware). Keep this in mind when adding routes.
