# YetiPure — Proof of Purity

[![Live site](https://img.shields.io/badge/Visit-YetiPure-0EA5E9?style=flat-square)](https://samuelcampozano.github.io/THE-YETI-app/)
[![Sui Testnet](https://img.shields.io/badge/Sui_Testnet-10%2F10_anchors-6B8E23?style=flat-square)](docs/CLAY_HACKATHON_SUBMISSION.md#proof-of-purity-anchors)
[![Languages](https://img.shields.io/badge/Languages-8-38BDF8?style=flat-square)](https://samuelcampozano.github.io/THE-YETI-app/)

**YetiPure is a global community platform for sharing and verifying real-world acts that protect clean water and the environment.** Anyone can browse the feed without a wallet, then share a local action—from a river cleanup to a reusable bottle refill—and let others see its proof on Sui and Walrus.

The live feed is **Pilot Chapter #1 · Manta Coast, Ecuador**: ten community acts and 23 comments showing how a chapter can take root in one place and be repeated in any city. [Take the guided tour](https://samuelcampozano.github.io/THE-YETI-app/?tour=1).

## Live app

| Community feed | On-chain proof ledger | Mobile feed |
| --- | --- | --- |
| ![YetiPure global community feed](docs/screenshots/desktop-feed.png) | ![YetiPure Sui Testnet proof ledger](docs/screenshots/onchain-ledger.png) | ![YetiPure community feed on mobile](docs/screenshots/mobile-feed.png) |

Explore the [Pilot Chapter #1 impact map](https://samuelcampozano.github.io/THE-YETI-app/) and inspect the ten [Sui Testnet proof anchors](docs/CLAY_HACKATHON_SUBMISSION.md#proof-of-purity-anchors).

## Proof people can check

Each act has a deterministic SHA-256 fingerprint. Its public proof record is archived on Walrus, and its digest is anchored in a Sui Move transaction. In the Proof Details view, visitors can independently fetch the Walrus record, recompute the fingerprint in their browser, and confirm the Sui transaction and event through Testnet GraphQL.

The On-Chain Ledger reads the shared PurityRegistry and recent events live. Its Open Impact Data view summarizes neighborhood and action categories, with CSV and JSON downloads for reuse.

## Global mission, local chapters

YetiPure turns Lofi the Yeti’s clean-water and environmental mission into a public record of community action. Manta is the first live chapter, not a geographic limit: the same feed, proof flow, and chapter model can support people protecting waterways and neighborhoods anywhere.

The interface supports English (EN), Spanish (ES), French (FR), Portuguese (PT), German (DE), Japanese (JA), Korean (KO), and Simplified Chinese (ZH). Browsing is open without a wallet; an account is needed to post and take account actions.

## Sui and Walrus architecture

- **Sui Move 2024:** a soulbound YetiBadge, proof anchoring, and peer-to-peer SUI tips.
- **Modern Sui reads:** `SuiGrpcClient` and `SuiGraphQLClient`; app reads do not use legacy JSON-RPC APIs.
- **Alias-aware wallet linking:** signatures are checked against the network with `checkAddressAliases: true`.
- **Walrus Testnet:** public proof documents accompany the feed’s blob IDs and Sui transaction digests.
- **Supabase:** Auth, persistent Yeti profiles, PostgreSQL, Storage, Row Level Security, and Realtime.
- **Open civic data:** verified public proof metadata is downloadable as CSV or JSON.

This public showcase uses Sui and Walrus Testnets. Testnet objects and blobs may expire or be reset; they demonstrate the integration and are not permanent production records. The package ID, registry ID, transaction links, and all ten pilot anchors are listed in the [CLAY submission kit](docs/CLAY_HACKATHON_SUBMISSION.md).

## Run locally

```sh
npm ci
cp .env.local.example .env.local
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`. Never commit local environment files, service-role keys, or wallet keystores.

## Content safety and operating cost

Authenticated post and comment writes pass through server-side validation, quotas, and database policies. The current deterministic mode does not call Cerebras and costs `$0.00` in model usage; it applies text and media checks but does not semantically classify images or translate user content. Cerebras-backed moderation and translation are optional and require a server-side Edge Function secret. The implementation and mode details are in [`docs/CEREBRAS_CASE_STUDY.md`](docs/CEREBRAS_CASE_STUDY.md).

## Checks

```sh
npm run check:secrets
npx tsc --noEmit
npm run build
node scripts/verify-full-experience-e2e.mjs
node scripts/verify-docs-links.mjs
```

The verification suite checks the public feed, Walrus records, Sui anchors, impact map, GraphQL ledger, and guided tour. Its temporary authenticated writes are cleaned up. See the [3:30-minute demo guide](docs/DEMO_RECORDING_GUIDE.md) and the [CLAY Hackathon submission kit](docs/CLAY_HACKATHON_SUBMISSION.md).
