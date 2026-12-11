# YetiPure Cerebras Pipeline

## Dual-mode architecture

The Edge Functions support a zero-cost deterministic path when `CEREBRAS_API_KEY` is absent, and the Cerebras path when that Edge Function secret is present. A capability request to `suggest-purity-act` reports the active mode; the composer hides Auto-Fill and its unused quota meter while deterministic mode is active. No browser bundle or local Vite setting contains the provider key.

```text
Authenticated request ──> User JWT ──> daily/user/IP/global quota reservation
                                      │
                     ┌────────────────┴────────────────┐
                     │                                 │
          no CEREBRAS_API_KEY               CEREBRAS_API_KEY present
                     │                                 │
       deterministic text/media guard         Qwen vision / gpt-oss
       $0 model spend; no semantic            moderation + translations
       image classification                  + impact badges
                     └────────────────┬────────────────┘
                                      │ approved
                           private Storage + Postgres
                                      │
                       SHA-256 proof + async Walrus archive
```

The no-key path validates text length and common spam/safety patterns, checks JPEG/PNG signatures and media size, assigns deterministic category impact labels, stores the original caption under all four locale keys, and archives the post proof to Walrus. It does not run a vision model: image semantics such as violence, nudity, or off-topic content cannot be reliably classified without an inference service. The Cerebras path retains semantic vision review and idiomatic language translation.

## Cerebras architecture

```text
Photo composer ── 512 px JPEG ──> suggest-purity-act ──> Qwen vision
      │                                category + editable caption
      └─ 1200 px JPEG ─────────> publish-purity-act ──> Qwen vision
                                       review + four translations + impact badges
                                               │ approved only
                                               └──> private Storage write + verified DB insert

Comment composer ──────────────> publish-purity-comment ──> gpt-oss text
                                                           └──> Qwen fallback
                                              moderation + four translations + DB insert

All three functions ──> Postgres check_ai_rate_limit (6 requests/minute per SHA-256 IP hash)
Public browser ── read-only RLS ──> acts, comments, and photos
```

When the provider key is configured, the browser sends a compressed 512 × 512 JPEG data URI for suggestions and model review, plus a separate full-resolution JPEG for approved uploads. The functions read the API key and service-role key from Supabase Edge Function secrets; neither key enters the browser bundle or Git history. Storage and database writes use the service role only after the active guard approves content. The public client retains read access and Realtime subscriptions.

## Model choices

- `qwen-3.8-27b` handles images and post review with `reasoning_effort: "none"`. Its vision request receives base64 JPEG data in the user message and returns strict JSON containing the moderation decision, selected category, four caption translations, and four impact badges.
- `gpt-oss-120b` handles comments with `reasoning_effort: "low"`. If that request fails or returns unusable output, the function retries with Qwen at `reasoning_effort: "none"`.
- All structured calls use `response_format.type = "json_schema"`, `strict: true`, explicit required keys, and `additionalProperties: false` on each object. No request combines tool calling with structured output.
- Suggestion calls use a 512 px JPEG capped at 45 KB and at most 240 output tokens. Publish calls cap output at 480 tokens; comment calls cap output at 320 tokens.

## Abuse controls and writes

The Edge Functions hash the forwarded client IP with a server-held salt before calling `public.check_ai_rate_limit`. The RPC uses an atomic upsert in the current minute bucket, allows six calls, denies the seventh, and removes buckets older than ten minutes. `public.ai_rate_limits` has RLS enabled and no public policies; only the service role can execute the RPC or access its table.

After the three functions were deployed and checked, the RLS lockdown removed public insert policies and table grants for acts and comments. It also blocks public inserts and updates into the `purity-photos` bucket. Existing public `SELECT` policies remain enabled. Authenticated users can toggle one upvote per act through an ownership-aware RPC; the legacy increment RPC is restricted to the service role. A production audit confirmed unauthenticated direct act and comment inserts return HTTP 401.

## Accounts and daily budget shield

Email accounts receive a persistent Yeti profile at signup. Public browsing stays open, while posting, commenting, suggestions, and upvotes require a verified user session. The Edge Functions validate the session, load the saved profile identity, and check quotas before choosing the deterministic or provider-backed path. In model mode, the Cerebras gatekeeper runs before any new post or comment reaches Storage or Postgres.

The quota RPC uses transaction-scoped advisory locks and enforces these ceilings before provider calls. In deterministic mode, user and IP call limits still apply even though model spend is zero:

- Per user: at most 3 AI calls per minute, 3 posts per UTC day, 10 comments per UTC day, and 5 suggestions per UTC day.
- Per IP hash: at most 15 total AI calls per UTC day across accounts.
- Global: at most 120 AI calls or $0.15 estimated model cost per UTC day. Model mode reserves a small per-action budget before the call and reconciles provider-reported token usage afterward; deterministic mode counts the request without charging the model-cost budget.

The private usage ledger records account, action, hashed IP, model, prompt/completion tokens, and estimated cost. Private daily IP and global counters preserve those two shared limits when an account is removed. `get_my_ai_quota()` returns each signed-in Yeti's current limits, usage, remaining slots, and UTC reset time.

When the provider secret is absent, Auth, the same quota RPCs, RLS lockdown, and server-side writes remain enforced. The deterministic guard keeps actual provider cost at zero, while daily action and IP call ceilings still apply. This path uses identity text maps rather than translated copy and cannot semantically inspect photos. Adding `CEREBRAS_API_KEY` to Supabase Edge Function Secrets activates model-backed review and translations without changing the frontend or editing local environment files.

## Live measurements

Measurements below are from a successful production run on 2026-12-10. Function latency is server-side; client latency includes the browser-to-function round trip. Token values are the provider's reported prompt and completion usage.

| Operation | Model | Server latency | Client latency | Prompt tokens | Completion tokens |
| --- | --- | ---: | ---: | ---: | ---: |
| Snap & Auto-Fill suggestion | Qwen vision | 369 ms | 1,878 ms | 522 | 47 |
| Approved post, translations, and impact badge | Qwen vision | 1,306 ms | 3,747 ms | 764 | 144 |
| Approved translated comment | gpt-oss | 503 ms | 1,301 ms | 443 | 127 |
| Initial tiny vision smoke request (64 px) | Qwen vision | 1,215 ms | — | 208 | 6 |
| Initial text smoke request | gpt-oss | 648 ms | — | 191 | 24 |

The production composer completed its suggestion interaction in 1,867 ms. A first cold vision request during an earlier run took 6,662 ms; warm production measurements were below 1 second for the model suggestion and comment calls and below 2 seconds for the post function. Model latency can vary with cold starts and provider load.

## Cost estimate

Using the measured post usage and the current shared-inference rates listed on [Cerebras pricing](https://www.cerebras.ai/pricing), Qwen costs $0.99 per million input tokens and $1.49 per million output tokens:

```text
Post review: (764 × $0.99 + 144 × $1.49) / 1,000,000 = $0.00097092
$5 / $0.00097092 ≈ 5,149 verified multimodal posts
```

That historical estimate counts one Cerebras gatekeeper call per post. Optional provider-backed features add their measured usage:

```text
Auto-Fill suggestion: (522 × $0.99 + 47 × $1.49) / 1,000,000 = $0.00058681
One translated comment: (443 × $0.35 + 127 × $0.75) / 1,000,000 = $0.00025030
```

At these measured token counts, using Auto-Fill and one comment on every post would cost about $0.00180803 per act, or about 2,765 acts per $5. The estimate excludes storage, database, and network charges and will vary with image tokenization, caption length, and provider pricing.

## Reproduce

1. Keep `CEREBRAS_API_KEY` absent for deterministic zero-cost mode, or add it directly to Supabase Edge Function Secrets to activate provider-backed checks. Do not place it in frontend variables.
2. Apply `supabase/cerebras_impact_migration.sql` and deploy the three functions with `npx supabase functions deploy suggest-purity-act publish-purity-act publish-purity-comment --remote=<project-ref> --no-verify-jwt`.
3. Confirm `GET /functions/v1/suggest-purity-act` reports the expected mode, and confirm the private key is never returned or included in browser assets.
4. Run `npx tsc --noEmit`, `npm run build`, and `node scripts/verify-full-experience-e2e.mjs`. The suite performs authenticated deterministic writes when the key is absent; it does not issue billable model requests by default. Teardown removes its temporary rows, Storage object, user, and only the IP/global call-count reservations grouped from that user's ledger rows. It preserves shared model spend and other users' quota usage. When the provider secret is present, model-backed write and suggestion tests are skipped unless they are explicitly opted into outside the default suite.

The production audit passed 24 checks: all ten existing Manta posts and their 23 comments remained unchanged; each post and comment rendered in all four locales; rejected content created no database rows or Storage objects; direct public writes to acts, comments, and photo storage were blocked; approved content was cleaned up after write verification; photos and logo loaded; and the production browser reported no failed requests, console errors, horizontal overflow, or key leakage in the bundle.
