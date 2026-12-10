# YetiPure Cerebras Pipeline

## Architecture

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

The browser sends a compressed 512 × 512 JPEG data URI for suggestions and model review, plus a separate full-resolution JPEG for approved uploads. The functions read the API key and service-role key from Supabase Edge Function secrets; neither key enters the browser bundle or Git history. Storage and database writes use the service role only after the gatekeeper approves content. The public client retains read access and Realtime subscriptions.

## Model choices

- `qwen-3.8-27b` handles images and post review with `reasoning_effort: "none"`. Its vision request receives base64 JPEG data in the user message and returns strict JSON containing the moderation decision, selected category, four caption translations, and four impact badges.
- `gpt-oss-120b` handles comments with `reasoning_effort: "low"`. If that request fails or returns unusable output, the function retries with Qwen at `reasoning_effort: "none"`.
- All structured calls use `response_format.type = "json_schema"`, `strict: true`, explicit required keys, and `additionalProperties: false` on each object. No request combines tool calling with structured output.
- Suggestion calls use a 512 px JPEG capped at 45 KB and at most 240 output tokens. Publish calls cap output at 480 tokens; comment calls cap output at 320 tokens.

## Abuse controls and writes

The Edge Functions hash the forwarded client IP with a server-held salt before calling `public.check_ai_rate_limit`. The RPC uses an atomic upsert in the current minute bucket, allows six calls, denies the seventh, and removes buckets older than ten minutes. `public.ai_rate_limits` has RLS enabled and no public policies; only the service role can execute the RPC or access its table.

After the three functions were deployed and checked, the RLS lockdown removed public insert policies and table grants for acts and comments. It also blocks public inserts and updates into the `purity-photos` bucket. Existing public `SELECT` policies remain enabled. Authenticated users can toggle one upvote per act through an ownership-aware RPC; the legacy increment RPC is restricted to the service role. A production audit confirmed unauthenticated direct act and comment inserts return HTTP 401.

## Accounts and daily budget shield

Email accounts receive a persistent Yeti profile at signup. Public browsing stays open, while posting, commenting, suggestions, and upvotes require a verified user session. The Edge Functions validate that session, load the saved profile identity, and only then check quotas and invoke a model. Each function still runs the Cerebras gatekeeper before any new post or comment reaches Storage or Postgres.

The quota RPC uses transaction-scoped advisory locks and enforces these ceilings before model calls:

- Per user: at most 3 AI calls per minute, 3 posts per UTC day, 10 comments per UTC day, and 5 suggestions per UTC day.
- Per IP hash: at most 15 total AI calls per UTC day across accounts.
- Global: at most 120 AI calls or $0.15 estimated model cost per UTC day. A small per-action reservation is charged before the model call and reconciled to provider-reported token usage afterward.

The private usage ledger records account, action, hashed IP, model, prompt/completion tokens, and estimated cost. Private daily IP and global counters preserve those two shared limits when an account is removed. `get_my_ai_quota()` returns each signed-in Yeti's current limits, usage, remaining slots, and UTC reset time.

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

That estimate counts one gatekeeper call per post. Optional features add their measured usage:

```text
Auto-Fill suggestion: (522 × $0.99 + 47 × $1.49) / 1,000,000 = $0.00058681
One translated comment: (443 × $0.35 + 127 × $0.75) / 1,000,000 = $0.00025030
```

At these measured token counts, using Auto-Fill and one comment on every post would cost about $0.00180803 per act, or about 2,765 acts per $5. The estimate excludes storage, database, and network charges and will vary with image tokenization, caption length, and provider pricing.

## Reproduce

1. Put the Supabase Management API token and Cerebras API key in the ignored local `.env`; keep only the Supabase URL, publishable key, and service-role key in ignored `.env.local`.
2. Run `node scripts/sync-cerebras-secret.mjs` to sync the Edge Function secret and record tiny model smoke metrics.
3. Apply `supabase/cerebras_impact_migration.sql`, deploy the three functions with `npx supabase functions deploy suggest-purity-act publish-purity-act publish-purity-comment --remote=<project-ref> --no-verify-jwt`, and run `node scripts/backfill-cerebras-impact.mjs`.
4. Verify the function endpoints, then apply `supabase/lockdown_rls_migration.sql`.
5. Run `npx tsc --noEmit`, `npm run build`, and `YETIPURE_URL=https://samuelcampozano.github.io/THE-YETI-app/ node scripts/verify-cerebras-e2e.mjs`.

The production audit passed 24 checks: all ten existing Manta posts and their 23 comments remained unchanged; each post and comment rendered in all four locales; rejected content created no database rows or Storage objects; direct public writes to acts, comments, and photo storage were blocked; approved content was cleaned up after write verification; photos and logo loaded; and the production browser reported no failed requests, console errors, horizontal overflow, or key leakage in the bundle.
