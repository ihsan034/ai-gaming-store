# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `npm run dev` runs the server with `tsx watch` (port 5000, override with `PORT`).
- `npm run build` compiles `src/` to `dist/` with `tsc`; `npm start` runs `dist/server.js`.
- `npm run typecheck` checks `src/`. `npm test` is still the npm placeholder and always fails; the only tests are for the pure budget/outlier helpers in `src/budget.ts`: `npx tsx --test test/budget.test.ts`.
- `GEMINI_API_KEY` must be in `.env`, otherwise the server exits on startup.
- The frontend (`public/`) is plain HTML/CSS/JS with no build step; Express serves it statically.

Real Gemini calls cost money (about 4 TL per recommendation). To test the endpoint, the rate limiter or the UI, stub Gemini (for example with `node -r` and a preload script that replaces `@google/genai`) instead of calling it.

## Architecture

One Express app in `src/server.ts` serves `public/` plus two routes: `GET /api/products` and `POST /api/recommend-pc`. There is no database; the catalog (`src/products.ts`) and the price cache live in memory.

`/api/recommend-pc` is a two-stage Gemini flow:
1. **Selection:** the compacted catalog (without `stock`) plus the rules in the system prompt go to Gemini, which returns product IDs and `budget_tl` as JSON. IDs not in the catalog are dropped and duplicates collapsed. Products with `stock: 0` are hidden from the model.
2. **Live prices:** only the chosen products are searched with Google Search grounding. A price is accepted only if its source is a real grounding result (`isSearchSource`) and is at least `MIN_PRICE_RATIO` (0.5) of the catalog price. There is deliberately no fixed upper bound, because real memory and SSD prices rose several times over the catalog values. Instead, a price above `OUTLIER_PRICE_RATIO` (3×) the catalog price goes through one verification search (`verifyOutliers`) and is accepted only if at least `MIN_VERIFYING_STORES` (2) different stores list a similar price; otherwise the catalog price is used and nothing is cached. This exists because on 28.11.2026 one seller's 42,583 TL listing (the kit was ~6,700 TL) pushed a 60,000 TL request to ~96,000 TL; it was a real listing, not a model mistake. Accepted prices are cached for 24 hours. Rejected or missing ones get one retry, then fall back to the catalog price. The response total is computed on the server from these prices, never taken from the model.
3. **Budget correction:** if the total exceeds `budget_tl` by more than `CORRECTION_THRESHOLD` (10%, `src/budget.ts`), `tryBudgetCorrection` asks Gemini once to rearrange the system using the live prices, and keeps the result only if it is cheaper and drops no category (`isImprovement`); otherwise the first answer is returned and a warning is logged. The threshold is 10% (not the 3% `BUDGET_TOLERANCE` used for the warning) because a real test on 60,000 TL showed a 4.6% overrun (62,762 TL) being "corrected" into a weaker 48,327 TL system; small overruns are left alone. The response has no `warnings` field; `budget_excess` holds the overrun in TL when the total passes the 3% tolerance (otherwise 0), and the page shows it under the total. `BUDGET_CORRECTION=off` disables this extra Gemini call.

Things that span files and are easy to break:
- **Thinking level:** `ThinkingLevel.LOW` is used only for the price search. On the recommendation call it caused budget overruns, so that call keeps the default.
- **Rate limits (`src/rateLimit.ts`):** per-IP per-minute, per-IP per-day and global per-day counters, all configurable by env vars (see README). The limiter validates the prompt before counting, so invalid requests don't consume quota. `trust proxy` is `3` because production traffic goes Cloudflare, then Render's internal network, then the server; changing it breaks per-IP limits.
- **Catalog and prompt rules:** compatibility rules (sockets, DDR type, PSU wattage, cooler tier) exist only as text in the system prompt in `server.ts`; the server does not validate them. CPUs with `specs.integrated_graphics` (ids 73, 74) may be sold without a GPU. The same flag is read in `public/script.js` (`renderProducts`) to decide whether a build counts as complete and shows its total, so keep both places in sync.
- **Frontend and catalog:** `public/script.js` loads `/api/products` once and reloads it if a recommendation contains an unknown ID (stale page after a catalog update). Cart, login and order history are demo-only and live in `localStorage`, with plaintext passwords and no real payment.
- **Language:** user-facing strings and code comments are Turkish. Keep that when editing.
- **Deployment:** Render builds with `npm install && npm run build` and starts with `npm start`; `dist/` is gitignored.

## Repository notes

- `docs/` holds the thesis and the design-patterns proposal PDF. It is intentionally untracked and must never be committed or pushed.
- The project is also a design-patterns course project. The planned GoF refactor (Abstract Factory, Builder, Adapter, Decorator, Chain of Responsibility, Strategy) is described in `docs/proje-onerisi.pdf` and is not implemented yet.
