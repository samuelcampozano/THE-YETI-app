# CLAY Hackathon Submission Kit

Use this copy-ready project brief for the CLAY submission. The package, registry, publish transaction, logo blob, proof blobs, and flagship anchors below were read from live Sui and Walrus Testnet records.

## Project details

**Project title:** YetiPure — Proof of Purity
**Website:** https://samuelcampozano.github.io/THE-YETI-app/
**Guided judge tour:** https://samuelcampozano.github.io/THE-YETI-app/?tour=1
**Public repository:** https://github.com/samuelcampozano/THE-YETI-app
**Project logo:** [`public/yeti-logo.png`](../public/yeti-logo.png)

### Short description (English)

YetiPure turns everyday care for the coast into a living community record. Share a photo of a local eco act, celebrate contributors, and verify each post with a content fingerprint, Walrus archive, or Sui transaction.

### Descripción corta (español)

YetiPure convierte el cuidado cotidiano de la costa en un registro comunitario vivo. Comparte una foto de una acción ecológica, celebra a quienes contribuyen y verifica cada publicación con una huella digital, un archivo en Walrus o una transacción en Sui.

### Long description (English)

YetiPure is a multilingual, real-time social feed for practical acts of care: refilling a reusable bottle, cleaning a beach, sorting recyclables, tending a tree, or leaving water for neighborhood animals. Community members browse without a wallet, explore an interactive map of Manta, join with a Yeti account, and contribute to a shared record of local action.

Each act has a deterministic SHA-256 fingerprint. Its proof document can be archived as a Walrus Testnet blob, while a Sui Move transaction can anchor the proof digest and category. A connected wallet can link to a persistent Yeti profile through a one-use signed challenge checked against Sui GraphQL with address-alias verification. Sui Testnet is used for the public demonstration; identifiers and transaction links below must be verified against the live network before submission.

### Descripción larga (español)

YetiPure es una red social multilingüe y en tiempo real para acciones concretas: rellenar una botella reutilizable, limpiar la playa, separar reciclaje, cuidar un árbol o dejar agua para los animales del barrio. La comunidad puede explorar el feed sin conectar una billetera, crear una cuenta Yeti y sumar sus acciones a un registro colectivo.

Cada publicación tiene una huella SHA-256 determinista. Su documento de prueba puede archivarse como un blob de Walrus Testnet y una transacción de Sui Move puede anclar la huella y la categoría. Una billetera conectada puede vincularse a un perfil Yeti persistente mediante un reto de un solo uso, verificado por Sui GraphQL con comprobación de alias de dirección. La demostración usa Sui Testnet; los identificadores y enlaces siguientes deben confirmarse en la red antes de enviar la postulación.

## Public network identifiers

| Field | Verified value |
| --- | --- |
| Sui network | `testnet` |
| Move package | `0xae519a47308dc5e491242fb98fa902fe6b66e131ac46f5cf959d52e497c48d0f` |
| Shared `PurityRegistry` object | `0xc7a99585937f7f416ac3dd19e1b0271f54f2bb731e756eac5a2bbe1396a119fb` |
| Package publish transaction | `HvocBfxvRPj1jmV1wW1cS8Ht3Y2DeBwnf93kfNfr1bAV` |
| Yeti logo Walrus blob | `qz6-o40ZUOVZ3WzCMa-gZc1UgqnzNDjesxHXO43lkDk` |
| `SolCostero#21` proof anchor | `FGiSdb5FUtwYWo5EWX1YR4Q9VYxVaYpTMsE4Putw5a26` |
| `BrisaMurcielago#14` proof anchor | `9ft1sN4y3TTqW5G4hpBTUatcG42AuYAikGL8jdZWXDRi` |
| `YetiPacifico#93` proof anchor | `F1tS5dyRxpcHFJv6i7WjegNzenumYRBE1HGHmncH7kA9` |

Explorer links:

- [Move package on Suiscan](https://suiscan.xyz/testnet/package/0xae519a47308dc5e491242fb98fa902fe6b66e131ac46f5cf959d52e497c48d0f)
- [PurityRegistry on Suiscan](https://suiscan.xyz/testnet/object/0xc7a99585937f7f416ac3dd19e1b0271f54f2bb731e756eac5a2bbe1396a119fb)
- [Package publish transaction](https://suiscan.xyz/testnet/tx/HvocBfxvRPj1jmV1wW1cS8Ht3Y2DeBwnf93kfNfr1bAV)
- [Logo blob on Walrus](https://aggregator.walrus-testnet.walrus.space/v1/blobs/qz6-o40ZUOVZ3WzCMa-gZc1UgqnzNDjesxHXO43lkDk)

### Manta proof archive

Each proof blob contains the public act ID, author, location, category, SHA-256 fingerprint, impact badges, translations, image URL, and timestamp.

| Yeti | Walrus proof blob | Sui anchor transaction |
| --- | --- | --- |
| `SolCostero#21` | `oEtkWAUqiDQLlRMr_BzQJ9AB9XWr6_j1uJJCdGyZGl4` | `FGiSdb5FUtwYWo5EWX1YR4Q9VYxVaYpTMsE4Putw5a26` |
| `BrisaMurcielago#14` | `Y9HHCXEx6r-e6ZrAWhtdlpvhAwsIGzcWYHipoPqxzck` | `9ft1sN4y3TTqW5G4hpBTUatcG42AuYAikGL8jdZWXDRi` |
| `YetiPacifico#93` | `S1hkX4tN825NU6P_SchSM5IGVIqZLpczvciWJTsah8o` | `F1tS5dyRxpcHFJv6i7WjegNzenumYRBE1HGHmncH7kA9` |
| `MareaClara#64` | `KGwBlKmL3yNsuNVC7T1zzB3oXUQR72rkd4Y-7TPPNac` | [`8CNpUZ67vmB8Fy1QVuyjZqWsXBvHnESyNY4N9LqpnMy1`](https://suiscan.xyz/testnet/tx/8CNpUZ67vmB8Fy1QVuyjZqWsXBvHnESyNY4N9LqpnMy1) |
| `BrisaAzul#108` | `bEIkB59wQbqN7o0wzEcjo98Rs1kHkS_jUOfkIferma0` | [`GTQjkRTsQCFZdY5qhUTNyobYHahBFWjtSH5VijqoJNAA`](https://suiscan.xyz/testnet/tx/GTQjkRTsQCFZdY5qhUTNyobYHahBFWjtSH5VijqoJNAA) |
| `EcoEsteros#45` | `tkHI9B7TEMA6aeFEWSbjHuTJPX37S7movEu5Ahj7W6E` | [`FwQ7FQEf5EjUj2j33ESVqN7MBTgznKi6UqYAK59sgnND`](https://suiscan.xyz/testnet/tx/FwQ7FQEf5EjUj2j33ESVqN7MBTgznKi6UqYAK59sgnND) |
| `HieloVerde#17` | `FAipwSTv82iDPaiDrVCyZGKagktRfJleQo41D-stVsA` | [`2184r34ntkow3rPGLbA6TGwngAv75p6Ebq9L8iV5RXo3`](https://suiscan.xyz/testnet/tx/2184r34ntkow3rPGLbA6TGwngAv75p6Ebq9L8iV5RXo3) |
| `GlaciarVerde#09` | `taiF8G1qF2XzOdOEJ8_SAKTnmpQ7A1iMo1KjGPhuuhU` | [`6fdTkym59QZBSYJgac56E8SkvSFpq7PvfioPwangFXfK`](https://suiscan.xyz/testnet/tx/6fdTkym59QZBSYJgac56E8SkvSFpq7PvfioPwangFXfK) |
| `YetiCostero#88` | `nVASYD_JVzQ7PKYu5LrOHmWbR4nz-KXh06yOfgkdjVo` | [`6kbcoTvKEqUV1Kt4oG4cdnbcGqtJ3BP9oAtxrwq4kJLG`](https://suiscan.xyz/testnet/tx/6kbcoTvKEqUV1Kt4oG4cdnbcGqtJ3BP9oAtxrwq4kJLG) |
| `ManabiPuro#51` | `FsoxlikELI1jkK4LdKQf_npULwVheBXwGAH734_vpNE` | [`Q4JKPS8qgRu4ZeEadRGB9pMtvuFgCP8sbN2hEHZwtYe`](https://suiscan.xyz/testnet/tx/Q4JKPS8qgRu4ZeEadRGB9pMtvuFgCP8sbN2hEHZwtYe) |

All ten Manta posts have an HTTP 200 Walrus proof blob and a successful Sui Testnet transaction anchor. The live app's On-Chain Proof Ledger reads the `PurityRegistry` and recent proof/tip events from Sui GraphQL. The [direct judge tour](https://samuelcampozano.github.io/THE-YETI-app/?tour=1) covers the feed, impact map, proof modal, ledger, and wallet security. The Testnet publisher and aggregator are the official public endpoints: `https://publisher.walrus-testnet.walrus.space` and `https://aggregator.walrus-testnet.walrus.space`. Testnet objects and blobs can be reset or expire; the artifacts demonstrate the integration and are not permanent production storage.

## Technical highlights

- Sui Move 2024 package for a soulbound YetiBadge, proof anchoring, and peer-to-peer SUI tips.
- Sui dApp Kit React with `SuiGrpcClient` for app reads; GraphQL for transaction and alias-aware signature verification. No application JSON-RPC APIs.
- Wallet-link signature verification sets `checkAddressAliases: true`; the verifier uses the network-confirmed address rather than deriving identity from a public key.
- Walrus Testnet stores compact, public proof documents. The feed retains blob IDs and transaction digests for independent inspection.
- A live GraphQL ledger displays registry proof/tip counters and verifiable transaction links; an SVG Manta coast map connects neighborhood activity to feed posts.
- **Independent proof verification:** visitors can compare the feed metadata with the Walrus proof JSON, recompute the SHA-256 fingerprint with browser Web Crypto, and check the Sui transaction and emitted event through Testnet GraphQL.
- **Open civic data:** the ledger exports public proof records as CSV or JSON and summarizes verified activity by neighborhood and eco-category.
- **Realtime presence and installability:** a lightweight Supabase Presence channel shows currently connected visitors without database writes; a scoped service worker caches the app shell while keeping live data network-first.
- Supabase Auth, Row Level Security, Realtime, and an eight-language interface: English (EN), Spanish (ES), French (FR), Portuguese (PT), German (DE), Japanese (JA), Korean (KO), and Simplified Chinese (ZH).
- **Zero-cost dual-mode guardrails:** with `CEREBRAS_API_KEY` absent, authenticated posts and comments use deterministic text/media validation, eight-locale schema-compatible content, daily quotas, SHA-256 proofs, and non-blocking Walrus archival at `$0.00` model spend. This path does not semantically classify image content or translate copy. Adding the key to Supabase Edge Function Secrets activates Cerebras Qwen vision and gpt-oss comment pipelines without frontend changes.
- User JWT checks, RLS write lockdown, and per-user, per-IP, and global call limits remain active in both modes. No Cerebras request is needed to verify this submission's chain artifacts.

## 3-minute demo recording guide

Use the detailed [recording checklist](DEMO_RECORDING_GUIDE.md) for camera framing, transition notes, and final preflight.

| Time | Shot | Narration / action |
| --- | --- | --- |
| 0:00–0:25 | Open the live feed | Show Manta acts and switch between Spanish and English. |
| 0:25–0:55 | Explore map and missions | Tap a neighborhood pin, clear the filter, then show the live category totals. |
| 0:55–1:40 | Verify one proof | Open Proof Details, run the three browser checks, and follow its Walrus and Sui links. |
| 1:40–2:20 | Open the ledger and public data | Show live registry counters and export the verified dataset as CSV or JSON. |
| 2:20–3:00 | Show wallet and close | Explain address-alias-safe wallet linking and the soulbound YetiBadge; finish on the feed. |

For exact timing, transition cues, and a recording preflight, follow [`docs/DEMO_RECORDING_GUIDE.md`](DEMO_RECORDING_GUIDE.md).

## Submission readiness checklist

- [x] Replace submission placeholders with live identifiers.
- [x] Confirm all ten Manta proof blobs return HTTP 200 from the aggregator.
- [x] Confirm all ten anchor transactions succeeded on Sui Testnet and match their posts.
- [ ] Run the in-browser verifier and show its three independent checks on an anchored post.
- [ ] Export the open impact data as CSV or JSON from the live ledger.
- [ ] Run `node scripts/verify-docs-links.mjs` to check the submission links and local screenshots.
- [ ] Run `node scripts/verify-full-experience-e2e.mjs` and record its pass count.
- [ ] Capture the live app with wallet popups and personal information excluded.
- [ ] Confirm every feature described above is deployed and visibly available on the submitted URL.
