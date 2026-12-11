# Sui developer notes — December 2026

Checked against the live Mysten Labs documentation, the Mysten Labs agent skills repository, and npm on December 11, 2026. These notes pin what was verified during this implementation; they are not a claim that every optional integration is enabled in production.

## Verified package versions

Latest npm versions at review time:

| Package | Version | Use |
| --- | ---: | --- |
| `@mysten/sui` | `3.1.2` | gRPC, GraphQL, signature verification, transaction builders, and zkLogin utilities |
| `@mysten/dapp-kit-react` | `3.0.5` | React dApp Kit generation 2 APIs (`createDAppKit`, `DAppKitProvider`) |
| `@mysten/enoki` | `2.0.5` | Optional Enoki wallet registration |

The package named `@mysten/dapp-kit` is the deprecated JSON-RPC-only package. The current React package is `@mysten/dapp-kit-react`; dApp Kit generation 2 APIs are used here. Pin package versions in the lockfile when installing.

The Mysten Labs accessing-data skill states that Sui Foundation disabled JSON-RPC on Mainnet full nodes the week of July 27, 2026, and `@mysten/sui` 3.x removed JSON-RPC clients and URL helpers. New code uses gRPC or GraphQL RPC.

## Network endpoints

| Network | gRPC | GraphQL |
| --- | --- | --- |
| Mainnet | `https://fullnode.mainnet.sui.io:443` | `https://graphql.mainnet.sui.io/graphql` |
| Testnet | `https://fullnode.testnet.sui.io:443` | `https://graphql.testnet.sui.io/graphql` |

The Mysten Labs frontend skill demonstrates `SuiGrpcClient` as the dApp Kit `createClient` result. Public endpoints are shared and rate-limited; use a provider endpoint for production-critical traffic. GraphQL is the network-backed verification path used by the wallet-link endpoint.

## Signature checks and address aliases

Sui GraphQL exposes `verifySignature(message, signature, intentScope, author, checkAddressAliases)`. For a personal-message challenge, pass UTF-8 message bytes encoded as base64, the wallet signature, `intentScope: PERSONAL_MESSAGE`, the claimed account `author`, and **`checkAddressAliases: true`**. The result is verified by the selected network. The gRPC `SignatureVerificationService` equivalent accepts `check_address_aliases: true` and an `address`.

Do not use offline verification for alias-aware identity. Do not identify an account by deriving an address from the returned public key. The account identity is the verified `author` address. Alias members can control all assets of the aliased address, so the UI must explain this before users link an address.

The current `@mysten/sui` 3.x verification helpers accept a network client and verify aliases when an address is supplied. GraphQL is used by the Edge Function here because it provides an explicit `checkAddressAliases` field and works without embedding a Sui signer.

## Post-quantum status

The official Sui post-quantum page says ML-DSA-65 user transaction signatures are live on Mainnet. The protocol documentation specifies Mainnet acceptance from protocol version 145. An account can add a post-quantum key as an address alias and preserve its address; the account is only post-quantum protected after all classical keys are removed from that alias set.

The same live roadmap lists Slush developer-mode support in December 2026, broader/public availability in January 2027, zkLogin quantum protections in Q1 2027, and Mysticeti/full-node checkpoint ML-DSA-44 work in February 2027. These are roadmap milestones, not guarantees of wallet support in this app today. Standard Wallet Standard wallets continue to work independently of Enoki configuration.

## dApp Kit and Enoki

Use `createDAppKit` from `@mysten/dapp-kit-react`, `DAppKitProvider` from the same package, and `SuiGrpcClient` from `@mysten/sui/grpc`. Its React UI components are exported from `@mysten/dapp-kit-react/ui`. `SuiGrpcClient` endpoints are shown above.

Enoki wallet registration uses `registerEnokiWallets` and Wallet Standard, allowing optional zkLogin wallets to appear with installed wallets. The checked `@mysten/enoki` 2.0.5 types expose Google, Facebook, Twitch, OneFC, and Playtron providers; Apple is not in that package's provider union, so this implementation does not advertise Apple sign-in. Activation requires an Enoki API key plus a supported provider's OAuth client ID and redirect URL. Keep the current app fully usable with those variables absent. Persist zkLogin salts safely; never log OAuth JWTs, salts, or proof material.

## Walrus

The official Walrus docs currently list these Testnet HTTP endpoints:

- Publisher: `https://publisher.walrus-testnet.walrus.space`
- Aggregator: `https://aggregator.walrus-testnet.walrus.space`

Uploads use `PUT /v1/blobs`; reads use `GET /v1/blobs/{blobId}`. Walrus stores blob bytes off-chain and returns a blob ID/certificate; Sui Move objects should store only the ID and metadata. The optional server-side archival hook is disabled unless an explicit publisher URL is configured and must never delay a post.

## Official references checked

- [Sui documentation index](https://docs.sui.io/llms.txt)
- [Post-quantum signatures](https://docs.sui.io/develop/transactions/transaction-auth/post-quantum-signatures)
- [Address aliases and signature checks](https://docs.sui.io/develop/transactions/transaction-auth/address-aliases)
- [GraphQL `verifySignature`](https://docs.sui.io/references/sui-api/sui-graphql/beta/reference/operations/queries/verify-signature)
- [Self-custody wallets and dApp Kit](https://docs.sui.io/onchain-finance/asset-custody/wallets/self-custody)
- [zkLogin wallets](https://docs.sui.io/onchain-finance/asset-custody/wallets/zk-login-wallets)
- [Sui gRPC](https://docs.sui.io/develop/accessing-data/grpc/using-grpc)
- [Sui GraphQL RPC](https://docs.sui.io/develop/accessing-data/graphql/graphql-rpc)
- [Sui post-quantum roadmap](https://www.sui.io/post-quantum)
- [Walrus documentation](https://docs.wal.app)
- [Mysten Labs agent skills](https://github.com/MystenLabs/skills)
