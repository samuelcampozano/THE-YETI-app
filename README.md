# YetiPure — Proof of Purity

A real-time community feed for small acts that keep our water, streets, and coastlines pure. Share a photo, leave a little good behind, and cheer on the Yetis doing the same.

## Local setup

```sh
npm install
cp .env.local.example .env.local
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local` to connect the live feed. Run `node scripts/verify-e2e.mjs` to check the live database, photos, Realtime, and UI.

## Supabase

The app uses Supabase Database for purity acts and counts, Storage for photos, and Realtime for fresh posts and verification counts. Apply [`supabase/schema.sql`](supabase/schema.sql) to a project. The provisioner creates a separate `yetipure-live` project and never modifies older projects.

New posts and comments pass through Supabase Edge Functions for content review, four-language translations, and localized impact badges. Photo suggestions use a separate thumbnail-only request. Postgres enforces a six-request-per-minute AI limit per hashed client IP, and public direct inserts are blocked. See [`docs/CEREBRAS_CASE_STUDY.md`](docs/CEREBRAS_CASE_STUDY.md) for the architecture, measured latency, token usage, and cost calculations.

## Docker

```sh
docker compose --env-file .env.local up -d --build
```

## Phase two

The schema reserves nullable `wallet_address`, `walrus_blob_id`, and `sui_tx_digest` fields for later Sui Move verification and Walrus photo storage.
