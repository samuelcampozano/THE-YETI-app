# YetiPure — Proof of Purity

A real-time community feed for small acts that keep water, streets, and coastlines pure. Share a photo, leave a little good behind, and cheer on the Yetis doing the same.

## Run locally

```sh
npm ci
cp .env.local.example .env.local
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`. The public feed can be browsed without a Sui wallet. Supabase email authentication is required for posting and account actions.

## Product architecture

- **Supabase:** Auth, Yeti profiles, PostgreSQL feed and comments, photo Storage, and Realtime updates.
- **Sui:** Wallet Standard and optional Enoki wallets, dApp Kit React, gRPC reads, and GraphQL signature verification. Wallet linking checks address aliases on-network with `checkAddressAliases: true`.
- **Proof records:** Existing acts have a deterministic SHA-256 fingerprint. Walrus Blob IDs and Sui transaction digests are optional, independently verifiable references.
- **Move:** `move/yetipure/` contains the YetiBadge, proof anchor, and tip package. The published Testnet package and registry identifiers are listed in [`docs/CLAY_HACKATHON_SUBMISSION.md`](docs/CLAY_HACKATHON_SUBMISSION.md).
- **Language:** The consumer UI supports Spanish, English, French, and Portuguese.

The Sui wallet and proof architecture, including verified API references and the post-quantum alias model, is described in [`docs/SUI_POST_QUANTUM_ARCHITECTURE.md`](docs/SUI_POST_QUANTUM_ARCHITECTURE.md) and [`docs/SUI_2026_DEV_NOTES.md`](docs/SUI_2026_DEV_NOTES.md).

## Content review and AI usage

New post and comment requests are routed through Supabase Edge Functions. Cerebras moderation and translation require the `CEREBRAS_API_KEY` Edge Function secret; check the live secret configuration before describing provider-backed moderation as active. Postgres quota and RLS protections remain server-side. The implementation and budget notes are in [`docs/CEREBRAS_CASE_STUDY.md`](docs/CEREBRAS_CASE_STUDY.md).

## Sui Testnet and Walrus Testnet

Install the Testnet toolchain with `suiup install sui@testnet`, run `sui move test` from `move/yetipure/`, and use the scripts under `scripts/` to publish and verify. Never place a Sui keystore or private key in this repository. Testnet objects and Walrus Testnet blobs are public, temporary development artifacts; do not treat them as permanent production records.

The ready-to-copy CLAY submission fields, live Testnet identifiers, proof links, and demo outline are in [`docs/CLAY_HACKATHON_SUBMISSION.md`](docs/CLAY_HACKATHON_SUBMISSION.md). Run the live verifier before recording a submission demo.

## Checks

```sh
npx tsc --noEmit
npm run build
node scripts/verify-e2e.mjs
node scripts/verify-onchain-live-e2e.mjs
```

The live verification scripts use read-only queries except for short-lived account security checks where explicitly documented. They do not call Cerebras. Do not run scripts that publish, upload, or send transactions unless those side effects are intended.

## Docker

```sh
docker compose --env-file .env.local up -d --build
```
