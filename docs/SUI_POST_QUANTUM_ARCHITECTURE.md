# YetiPure Sui and post-quantum architecture

This phase adds an optional Sui identity and proof layer to the existing YetiPure app. Public feed browsing and Supabase email authentication continue to work when no Sui wallet or Enoki configuration is present.

## System shape

```text
Browser
  ├─ Supabase email session ── authenticated profile
  ├─ Wallet Standard / optional Enoki wallet
  │    └─ signs a one-use YetiPure personal-message challenge
  ├─ dApp Kit 2 React provider ── SuiGrpcClient for wallet reads
  └─ Feed proof drawer ── proof hash / optional Walrus ID / optional Sui digest

Supabase Edge Functions
  ├─ sui-wallet-challenge ── requires the existing Supabase user JWT
  └─ sui-wallet-link ── consumes a five-minute nonce, verifies on Sui GraphQL
       with verifySignature(checkAddressAliases: true), then updates that user's profile

Postgres
  ├─ yeti_profiles.sui_* ── verified wallet association and network
  ├─ sui_auth_nonces ── private, single-use challenge rows
  └─ purity_acts.proof_sha256 ── SHA-256 of image URL, caption, location, and UTC timestamp

Move / Walrus (optional follow-on)
  ├─ yetipure::purity ── badge, shared registry, proof event, SUI tip event
  └─ Walrus ── optional off-chain proof archive; YetiPure only stores a blob ID
```

## Data and signature verification

The SQL migration adds nullable Sui profile values and proof references. Existing feed rows are preserved; only missing `proof_sha256` values are backfilled. The canonical hash input is UTF-8:

```text
image_url + "\n" + caption + "\n" + (location or "") + "\n" + created_at_iso_utc_milliseconds
```

New posts use the same canonical order and ISO UTC timestamp format. The hash fingerprints the selected fields; it does not prove that a photo depicts the caption or that an event happened in the physical world.

Wallet linking first requires a valid Supabase user JWT. The challenge binds the Sui address, signed-in Yeti handle, one-time nonce, and expiry. The link function verifies the Sui personal message with the network selected by the user. It enables GraphQL `verifySignature` alias checks explicitly, stores the verified `author` address as identity, and consumes a nonce once. No public key-derived address or local/offline verification is used. Alias membership authorizes control over the account, so users should only link aliases they trust.

The selected SDK path uses `@mysten/sui` gRPC for app reads and GraphQL for the alias-aware verification operation. The deprecated JSON-RPC SDK and methods are not used.

## Post-quantum readiness

Sui ML-DSA-65 transaction signatures are live on Mainnet. Address aliases let an account keep its address while authorizing another key, including an ML-DSA-65 address. The off-chain wallet-link verifier must check aliases against network state; setting `checkAddressAliases: true` is a required security property, not a UI badge. An address is not fully post-quantum protected while a classical signing key remains in its alias set.

Wallet support is a separate rollout. Sui's published plan places Slush developer mode in December 2026, wider availability in January 2027, zkLogin quantum protections in Q1 2027, and Mysticeti/checkpoint ML-DSA-44 changes in February 2027. YetiPure does not claim that a connected wallet is quantum-ready unless that status is positively verified.

## Optional Enoki zkLogin

The checked Enoki SDK exposes Google, Facebook, Twitch, OneFC, and Playtron. Its current provider types do not include Apple. The app only registers an available provider when its Enoki API key, OAuth client ID, and redirect URL are configured; installed Wallet Standard wallets remain available without those values.

To activate Google zkLogin later:

1. Create an Enoki project and allowlist the production site and local development origin.
2. Configure the Google OAuth client with the matching callback URL in Enoki.
3. Add `VITE_ENOKI_API_KEY`, `VITE_GOOGLE_CLIENT_ID`, and the documented redirect URL as build-time GitHub Actions variables, then rebuild Pages.
4. Keep zkLogin salt handling in the supported wallet flow. Never log OAuth tokens, salts, or proof material.

## Move package and tipping

`move/yetipure/` contains the Move package and unit tests. `init` creates the admin capability and shared registry. Sui's Display V2 registry is a shared system object that cannot be passed to `init`, so `setup_badge_display` creates its metadata in a separate authorized call. The deploy helper requires an explicit `testnet` or `mainnet` argument and does not publish automatically. Publishing needs a locally configured Sui CLI wallet and network gas; the returned package/object IDs must be recorded before the app can read a minted badge. A SUI tip is a peer-to-peer transfer, but network gas still applies.

## Walrus archive

Walrus stores the proof JSON off-chain and returns a blob ID. The optional archive helper is off by default and only runs when `WALRUS_PUBLISHER_URL` is explicitly configured. It uses a short timeout and cannot delay or fail a post. The blob ID is metadata; the blob contents do not go into Move object fields.

## Current activation status

This architecture separates implemented support from external rollout requirements. Wallet connection, nonce issuance, alias-aware server verification, local proof fingerprints, and the Move source package can be available independently. Enoki needs provider configuration; Walrus needs an operator-selected publisher and funding model; an on-chain badge requires publishing the Move package. See [the verified December 2026 reference notes](./SUI_2026_DEV_NOTES.md) for versions, endpoints, and official links.
