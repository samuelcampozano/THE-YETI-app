# YetiPure — Proof of Purity

[![Live site](https://img.shields.io/badge/Visit-YetiPure-0EA5E9?style=flat-square)](https://samuelcampozano.github.io/THE-YETI-app/)
[![Sui Testnet](https://img.shields.io/badge/Sui_Testnet-10%2F10_anchors-6B8E23?style=flat-square)](docs/CLAY_HACKATHON_SUBMISSION.md#proof-of-purity-anchors)
[![Languages](https://img.shields.io/badge/Languages-EN%20%7C%20ES%20%7C%20FR%20%7C%20PT%20%7C%20DE%20%7C%20JA%20%7C%20KO%20%7C%20ZH-38BDF8?style=flat-square)](https://samuelcampozano.github.io/THE-YETI-app/)

A real-time community feed for small acts that keep water, streets, and coastlines pure. Share a photo, leave a little good behind, and cheer on the Yetis doing the same. Take the [60-second guided tour](https://samuelcampozano.github.io/THE-YETI-app/?tour=1).

## Live app

| Community feed | On-chain proof ledger | Mobile feed |
| --- | --- | --- |
| ![YetiPure desktop community feed](docs/screenshots/desktop-feed.png) | ![YetiPure Sui Testnet proof ledger](docs/screenshots/onchain-ledger.png) | ![YetiPure mobile community feed](docs/screenshots/mobile-feed.png) |

Browse the [Manta coast impact map](https://samuelcampozano.github.io/THE-YETI-app/) and inspect all ten [Sui Testnet proof anchors](docs/CLAY_HACKATHON_SUBMISSION.md#proof-of-purity-anchors).

## Verify and reuse the public data

Every post's Proof Details view can independently verify its Walrus archive, SHA-256 fingerprint, and Sui Testnet anchor in the browser. The On-Chain Ledger also includes an open civic data view with neighborhood and category summaries and downloadable JSON or CSV records.

## Run locally

```sh
npm ci
cp .env.local.example .env.local
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`. The public feed can be browsed without a Sui wallet. Supabase email authentication is required for posting and account actions.

## Product architecture

- **Supabase:** Auth, Yeti profiles, PostgreSQL feed and comments, photo Storage, and Realtime updates.
- **Sui:** Wallet Standard and optional Enoki wallets, dApp Kit React, gRPC app reads, and a live GraphQL proof ledger. Wallet linking checks address aliases on-network with `checkAddressAliases: true`.
- **Proof records:** All ten Manta acts have deterministic SHA-256 fingerprints, public Walrus proof blobs, and successful Sui Testnet anchor transactions.
- **Independent verification:** Browser-side Web Crypto and Sui GraphQL checks compare each feed record with its Walrus proof and emitted on-chain anchor event.
- **Open data:** Export the public feed's proof metadata, neighborhood coverage, and category totals as JSON or CSV.
- **Manta coast map:** A lightweight SVG maps live acts to local neighborhoods without map tiles or third-party tracking.
- **PWA and presence:** A scoped service worker keeps the app shell available offline while fetching live content from the network; Realtime Presence shows connected visitors without storing presence rows.
- **Move:** `move/yetipure/` contains the YetiBadge, proof anchor, and tip package. The published Testnet package and registry identifiers are listed in [`docs/CLAY_HACKATHON_SUBMISSION.md`](docs/CLAY_HACKATHON_SUBMISSION.md).
- **Language:** The consumer UI supports eight global languages: English (EN), Spanish (ES), French (FR), Portuguese (PT), German (DE), Japanese (JA), Korean (KO), and Simplified Chinese (ZH).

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
node scripts/verify-full-experience-e2e.mjs
```

The live verification suite checks the public feed, the ten Sui anchors, the Walrus records, the map, GraphQL ledger, and guided tour. Its temporary authenticated writes are cleaned up. Deterministic mode does not call Cerebras. Do not run scripts that publish, upload, or send transactions unless those side effects are intended.

Check README and submission links with `node scripts/verify-docs-links.mjs`. See the [3-minute demo recording guide](docs/DEMO_RECORDING_GUIDE.md) for the on-screen walkthrough.

## Docker

```sh
docker compose --env-file .env.local up -d --build
```
