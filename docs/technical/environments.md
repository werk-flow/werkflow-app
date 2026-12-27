# Environments

- **Local** is one machine's [Supabase stack](#the-local-test-stack), shared by its worktrees ([0006](../decisions/0006-testing-architecture.md)).
- **Staging** is the shared test system. Its database and storage serve the deployed `main` build, which can lag behind migrations.
- **Production** serves customers from the released `production` branch ([0003](../decisions/0003-dev-prod-environment-split.md)).

## Names that stay

- Vercel uses `Preview` for staging and creates GitHub's matching environment.
- The guard reads production first, staging second from the `Supabase project` row.
- Renaming the staging bucket would require copying objects.
- In credential rows, `DEV` means staging. Keep names until renewal to avoid extra rotations.
- The expiry check requires `dev` for nonproduction credentials, including CI.
- MCP clients launch `scripts/mcp/supabase-dev.ts` by path.
- Worktrees link the owner's staging backup by filename, `.env.dev-backup`.
- `bun run dev` starts a local server. `env:dev` selects staging for the `cloud` canary.

## The two cloud backends

|  | Production | Staging |
| --- | --- | --- |
| Supabase project | `jbgaqpdjauzoocplgdsn` | `mbkkzuqjbdvzelqvuzcn` ("WerkFlow App Staging") |
| Supabase organization | "WerkFlow" (`svxdwqapsmvfkchswonc`), Pro plan | The same |
| Region | AWS eu-central-1 | The same |
| R2 bucket (EU jurisdiction) | `werkflow-documents-prod` | `werkflow-documents-dev` (CORS allows localhost and the staging URL) |
| Auth site URL | `https://app.werk-flow.app` | `http://localhost:3000` |

Both use Micro compute for one business. Latency rises with concurrency. Canary timings cannot predict capacity.

### Vercel

- Set the matching project and bucket in each Vercel environment. For `NEXT_PUBLIC_SITE_URL` (the [IDS basket return](../features/inventory.md#opening-a-wholesalers-shop)), use the production domain in Production and the staging URL below in Preview.
- Vercel Authentication protects `https://werkflow-app-git-main-werkflows-projects.vercel.app`. Allow staging Auth redirects there for invites and passwords. The phone app uses [another address](phone-setup.md).
- Git builds `production` on [release](#release-and-rollback). At 17:00 Berlin the nightly dispatches `staging.yml` if no dispatch succeeded or `main` changed since the last success. [Manual deploy](../../.claude/skills/staging-journey/SKILL.md#before-you-start) with `gh workflow run staging.yml --ref main`.
- The Ignored Build Step cancels other builds without failure mail, even without `vercel.json` (`git.deploymentEnabled`). Health fails if it differs from `.github/vercel/ignored-build-step.sh`. Update both together.
- `SUPABASE_ACCESS_TOKEN` is never on Vercel.

### Provider configuration

Document each dashboard change in its owner doc the same day. Whoever requested it records what, where, why and how to undo it.

Match Auth settings, mail templates, SMTP and rate limits across projects in their dashboards.

- After production Auth changes, run [PROD inspection](#which-tool-reaches-what) with `-f auth=compare`. `-f auth=apply` copies mail settings and selected Auth flags to staging.
- `bun run auth:check` compares staging Auth with `lib/security/supabase-project-checks.ts`. Update both together.
- Owner decisions: skip point-in-time recovery, database network restrictions, Supabase branching and GitHub's deploy integration. Enable signup CAPTCHA at public launch.
- Owner duties no API covers: Supabase account MFA and a second organization owner.

## Credentials

When requesting a key, ask for its expiry and revocation of its predecessor.

- Each Monday, `health.yml` tests credentials read-only and checks tracked dates. It warns within 30 days and fails after expiry, or when GitHub or Vercel reports another date. Either opens or updates "Weekly health check failed". [Production alerts](recovery-and-incidents.md#monitoring) assign the owner.
- `GET /api/health` and the Supabase `health` function require `x-health-check-token` and return only runtime check names and states.
- Set function secrets in the dashboard. `supabase secrets set` uploads the checkout's mail capture settings and stops hosted mail (`local_mail_capture`, `refuse-account-sign-in.ts`).

| Credential | Lives in | Used by | Expires | Rotate |
| --- | --- | --- | --- | --- |
| `SUPABASE_ACCESS_TOKEN` | GitHub repository secret | Staging, release, rollback: deploy edge functions; never database read | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Supabase Access Tokens; `gh secret set`; revoke the old. Update its `credential-expiry.tsv` date. |
| `SUPABASE_DEV_READ_TOKEN` | GitHub repository secret | Release, staging: read-only SQL on DEV | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Supabase Access Tokens: `werkflow-dev-ledger-read`, DEV, Database read only. `gh secret set`, run `health.yml`, revoke the old. Update its `credential-expiry.tsv` date. |
| `PROD_INSPECT_SUPABASE_TOKEN` | Environment `production` | The [PROD inspection](#which-tool-reaches-what) | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Supabase Access Tokens: PROD, read-only: Database, Advisors, Auth config. `gh secret set --env production`, revoke the old. Update its `credential-expiry.tsv` date. |
| `DEV_INSPECT_SUPABASE_TOKEN` | Environment `production` | The [PROD inspection](#which-tool-reaches-what) reads DEV | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Supabase Access Tokens: DEV, read-only: Database, Auth config. `gh secret set --env production`, revoke the old. Update its `credential-expiry.tsv` date. |
| `DEV_AUTH_SYNC_SUPABASE_TOKEN` | Unset in environment `production` | [PROD inspection](#which-tool-reaches-what), `auth: apply` | Unset | Supabase token scoped to DEV with Auth config and Project settings write. `gh secret set --env production`. |
| [Agent keys](machine-setup.md#agent-keys) | Agent machines | Agents | Per key | [There](machine-setup.md#agent-keys) |
| `VERCEL_TOKEN` | GitHub repository secret | Staging deploys, release and rollback promote | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Vercel Tokens, team-scoped; `gh secret set`; revoke the old. Update its `credential-expiry.tsv` date. |
| [`EXPO_TOKEN`](phone-setup.md#expo) | GitHub environments | Phone app updates | [There](phone-setup.md#expo) | [There](phone-setup.md#expo) |
| `PROD_WATCH_VERCEL_TOKEN` | Environment `production` | The [production watcher](recovery-and-incidents.md#monitoring) | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Vercel Tokens: `werkflow-PROD-watch-github`, team-scoped; `gh secret set --env production`, run `prod-watch.yml`, revoke the old. Update its `credential-expiry.tsv` date. |
| Boat API key | `~/.config/werkflow/boat-api-key`, [mode 600](boat-verification.md#the-key-contract) | [Boat](boat-verification.md) | `boat-api-key.expires` (the Boat runner warns) | [Renew](boat-verification.md#renew-the-key) |
| `WERKFLOW_DATANORM_TOKEN` | Vercel, Production and Preview, Sensitive | Vercel builds fetch the private reader (`lib/inventory/wholesaler-reader-install.ts`) | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Owner's fine-grained GitHub token: `werk-flow/werkflow-datanorm` only, Contents read-only, longest expiry. Set both Vercel rows, redeploy, revoke old. Update its `credential-expiry.tsv` date. Delete once the reader moves here. |
| `SIBLING_REPOSITORIES_TOKEN` | GitHub repository secret | CI clones werkflow-business for `docs:check` | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Owner's fine-grained GitHub token: `werk-flow/werkflow-business` Contents read-only. `gh secret set`, revoke the old. Update its `credential-expiry.tsv` date. |
| `DEV_DATABASE_URL` | GitHub repository secret | Staging: `supabase db push` | With its password | DEV Database settings: reset the password; `gh secret set` the new connection string. |
| `PROD_DATABASE_URL` | GitHub environment `production` | Release: `supabase db push` | With its password | As for DEV, with `gh secret set --env production`. |
| `PRODUCTION_DEPLOY_KEY` | GitHub environment `production` | Release: advances `production` | Never | `ssh-keygen -t ed25519`, add its public half as a write deploy key, `gh secret set PRODUCTION_DEPLOY_KEY --env production`, delete the old one. |
| `HEALTH_CHECK_TOKEN` | GitHub repository secret, Vercel (both rows), Supabase secrets of staging and production | The health endpoints and the weekly run | Never | One new value (`openssl rand -hex 32`): `gh secret set`, both Vercel rows, both Supabase dashboards; redeploy both. |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | GitHub repository secret; Vercel | The weekly run past staging's protection | Never | Vercel, Protection Bypass for Automation: regenerate, `gh secret set`. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Vercel | Supabase clients | Never | Supabase API keys: create one, set it in Vercel, redeploy, delete the old one. |
| `SUPABASE_SECRET_KEY` | Vercel | Admin client, edge-function calls | Never | As above. The functions accept every secret key of their project. |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Vercel: staging R2 token (Preview), production R2 token (Production) | Document storage | Never | Cloudflare R2, Manage API tokens. Scope to the bucket, set both, redeploy, delete the old. |
| `CRON_SECRET` | Vercel, Production | Vercel Cron: [storage purge](document-storage-and-access.md#storage-cleanup), [report deletion](../features/problem-reports.md#current-product-baseline) and [reconciliation](../features/commercial-and-finance.md#current-product-baseline) | Never | `openssl rand -hex 32`, redeploy. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_MONTHLY_PRICE_ID` | Vercel Preview (sandbox); Production empty until go-live | `lib/werkflow-billing/`, `lib/subscription/` | Never | Roll in Stripe, set, redeploy. |
| `WERKFLOW_SELLER_*` | Vercel | `lib/werkflow-billing/seller.ts`; `_VAT_ID` optional | Never | Set, redeploy. |
| `PROBLEM_REPORT_HANDOUT_SECRET` | Vercel; `~/.config/werkflow/problem-report-handout.env`, mode 600, with `PROBLEM_REPORT_HANDOUT_ORIGIN` and an optional `VERCEL_AUTOMATION_BYPASS_SECRET`, on each machine that runs report threads | The [hand-out](problem-report-scrubbing.md#hand-out): `report-dispatch`, `scripts/report-thread.ts` | Never | `openssl rand -hex 32` on Vercel and in each file, redeploy. |
| `SUPPORT_USER_IDS` | Vercel, Production and Preview (production ids, staging ids) | [Support allowlist](../features/problem-reports.md#current-product-baseline) | Never | Set, redeploy. |
| `POSTHOG_PROJECT_API_KEY`, `POSTHOG_ORGANIZATION_IDS` | Vercel | [Usage statistics](security.md#mail-and-providers) | Never | Rotate in PostHog, redeploy. |
| `WHOLESALER_ACCESS_KEY`, `OMD_CLIENTS` | Vercel, Sensitive | `lib/wholesaler-access/` | Never | Key: `1:`+`openssl rand -base64 32`; prepend `2:<new>,`, keep used versions. Clients: JSON wholesaler→id. Redeploy. |
| `EMAIL_OTP_HASH_SECRET` | Vercel | Email-change code hashes and rate-limit subjects | Never | Only after a leak: it voids pending email-change codes and restarts rate-limit windows. |
| `RESEND_API_KEY`, `FROM_EMAIL` | Supabase secrets, one key per project; Vercel | Mail functions; `lib/delivery/send-email.ts` | Never | Resend: new sending key per project, set in Supabase secrets and Vercel, redeploy, delete the old. |
| `WERKFLOW_ALARM_EMAIL`, `WERKFLOW_BILLING_REPLY_TO`, `RESEND_WEBHOOK_SECRET` | Vercel | Alarm, reply-to, webhook | Never | Set, redeploy. |
| `WERKFLOW_KI_ANTHROPIC_KEY` (Production) | Vercel Production, Sensitive | [KI model calls](../features/ai-automations.md#current-product-baseline) | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Anthropic Console: new key; set, redeploy, revoke the old. Update its `credential-expiry.tsv` date. |
| `WERKFLOW_KI_ANTHROPIC_KEY` (Preview) | Vercel Preview, Sensitive | [KI model calls](../features/ai-automations.md#current-product-baseline) | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Anthropic Console: new key; set, redeploy, revoke the old. Update its `credential-expiry.tsv` date. |
| Owner token review | Token pages: Supabase, Vercel, GitHub, Anthropic | Finds keys without a row | [Tracked date](../../.github/scripts/credential-expiry.tsv) | The owner sends each key's name and expiry date. Revoke or add a key without a row. Move the `credential-expiry.tsv` date three months on. |

Supabase injects `SUPABASE_SECRET_KEYS` into every function. `supabase_secret_keys` checks that mail functions read it. Health checks only dates for workstation tokens, `WERKFLOW_DATANORM_TOKEN` and `WERKFLOW_KI_ANTHROPIC_KEY`, and skips `WHOLESALER_ACCESS_KEY`.

## The local test stack

The Supabase CLI uses Docker Engine in WSL Ubuntu or Colima on macOS. `supabase/config.toml` sets ports, Auth, storage and mail capture (Mailpit).

- A workstation's stack holds only `main`'s schema. `check:changed` fails on any other change.
- The keys are the CLI's defaults, not secrets.
- Analytics is off; the lab recorder reads Kong's access log through `docker logs`.
- PostgREST truncates at its row limit without an error, locally and hosted. Read in pages ([add a list](realtime-and-caching.md#add-a-list)). Never raise the limit to hide the bound.
- `bun run env:local` writes `http://127.0.0.1:54321` and the test-server origin to `.env.local`. Rebuild after switching to refresh `NEXT_PUBLIC_*`.
- A reset or crash stops the edge runtime; the test server and CI wait start it.
- After editing `[edge_runtime.secrets]`, reload the edge runtime and verify capture before email tests.

## Env-file ownership

`.env.local` selects the backend. Next.js loads no gitignored `-backup` file.

```bash
bun run env:local  # application tests
bun run env:dev    # staging (canary and inspection)
bun run env:prod   # production (owner only)
```

## Which tool reaches what

Agents never read production data. Tool results reach the model provider. Claude Code and Codex hooks enforce these limits with [known gaps](enforcement-ladder-backlog.md). `.claude/hooks/refuse-production-mcp.ts` blocks production Supabase access and Vercel logs, build events and traces except Preview runtime logs and staging build logs (`stagingDeploymentJobs`). [Never sign in](security.md#never). `.claude/hooks/refuse-account-sign-in.ts` blocks listed sign-ins and all Vercel CLI calls.

| Access path | Production | Staging | Notes |
| --- | --- | --- | --- |
| claude.ai Supabase connector | no | no | Organization-wide: the MCP hook refuses it here, `deniedMcpServers` in `~/.claude/settings.json` elsewhere. |
| MCP server `supabase` | never | read only | `scripts/mcp/supabase-dev.ts` on the [agent token](machine-setup.md#agent-keys) ([step 4](machine-setup.md#set-up-a-new-machine)). |
| Supabase CLI (`bunx supabase`) | never link or push | read only | Link only to staging. |
| PROD inspection (`prod-inspect.yml`) | structure only | compared | |
| Management API | through the PROD inspection only | read only | The `*:check` scripts, through `lib/security/dev-management-api.ts`. |
| R2 tokens | production bucket only | staging bucket only | Runtime tokens cannot manage settings. `scripts/setup-r2-cors.ts` needs a bucket-admin token. |
| Local stack | n/a | n/a | The Supabase CLI and psql through `docker exec`. MCP cannot reach it. |
| Vercel MCP connector | metadata and counts only | yes; staging build logs | Deployment state, aliases and `vercel.request.count` counts by the hook's `SAFE_DIMENSIONS` (`lib/security/production-access.ts`). The MCP hook refuses a decrypted environment value. |
| Staging bypass, Stripe sandbox key | protected links only; never | staging; sandbox | [Agent keys](machine-setup.md#agent-keys) |

## The migration rule

1. Every schema change is a committed file in `supabase/migrations/` first. A PR carries at most one migration, with its regenerated types: `bun run types:generate -- --local` writes them and leaves the shared stack alone ([types on Boat](boat-verification.md#types-on-boat)). CI fails while the committed types differ. Only `bun run stack:sync` writes the [shared local stack](../../.claude/skills/supabase-live-workflow/SKILL.md#the-shared-local-stack), from `main`. Keep the version `supabase migration new` stamps. Rename only when `bun run migrations:order` says so: for a version `main` or an open PR holds, or an object a higher `main` version changes.
2. A migration that creates a table follows [add a table](security.md#add-a-table).
3. On `main`, every push or dispatch runs `staging.yml`. It applies `supabase db push --include-all` to staging and deploys edge functions. Only dispatches deploy the app. Never migrate staging manually. `bun run migrations:check` and the canary detect divergent history. CI (`advisors:check:local`) and staging (`advisors:check`) reject unreviewed findings and stale `ADVISOR_EXCEPTIONS`.
4. Only [release](#release-and-rollback) migrates production, after staging records each version. Never link, push or apply a migration to production by hand.
5. Migrations are expand-only: the previous release must work against the new schema (Instant Rollback). Add the replacement first. A drop or rename waits until a release has replaced the build that used the object. `bun run migrations:order` checks new files through `lib/testing/local-stack/migration-compatibility.ts`. It refuses a statement the previous code may not survive, including a changed function signature or parameter name, unless the comment directly above it reads `-- @destructive: after release <production commit>: <reason>`. CHECK and foreign-key constraints on existing tables require `not valid`, even with a marker, to skip existing-row scans. Function bodies and return shapes stay review points.
6. Product code tolerates values it does not know yet, such as an enum value a newer release writes. The [backlog](enforcement-ladder-backlog.md) lists the reads that do not yet. A release that writes a new value to one of them is not rollback-safe, and its PR says so.
7. Never edit the `*baseline*` repair migrations.
8. A Realtime transport change has no expand step: pause writes, drain requests from the old app, change the database, deploy the compatible app, make open tabs reload, verify an authorized receiver, then reopen writes.

Between releases, a `@destructive` migration waits only for a production release and can break older staging builds until redeployment, so [deploy staging](#vercel) before use. `migrations:check`, `types:check` and `realtime:check` omit whole schemas and function bodies. `lib/testing/local-stack/migration-targets.ts` names order gate limits. [PROD inspection](#which-tool-reaches-what) fails on drift by comparing app object hashes once both ledgers match.

## Work in a worktree

T3 Code runs `scripts/setup-worktree.ts` per worktree.

- Wait for `.t3/setup-done` before any command. `.t3/setup-running` explains delays (`lib/testing/runner/setup-turn.ts`). On `.t3/setup-failed`, fix the cause and rerun `bun scripts/setup-worktree.ts`.
- After `bun.lock` or `lib/inventory/wholesaler-reader-pin.json` changes, run `bun install --frozen-lockfile`.
- A checkout keeps its own `.next`, workspace lock, `.agent-logs/` and ports (`lib/testing/runner/app-port.ts`).
- Every worktree shares one local stack. Worktrees' browser groups run side by side, except one that measures or restarts a stack service: it holds the stack alone (`lib/testing/runner/stack-lock.ts`).
- `bun run check:changed`, `test:verify`, `typecheck`, `build` (a test server's too), `lint` over 150 files or without room, and `test:unit` over 20 convention tests take a machine-wide slot (`lib/testing/runner/heavy-slot.ts`): the first unless the machine is blocked, further ones with room under the load line (`bun run room`). Serving and CI take none. A hook refuses direct whole-repository `tsc`, any `eslint` or `next build`, naming the slot command (`lib/testing/runner/heavy-command.ts`). Other heavy work: `bun scripts/heavy.ts -- <command>`.
- Hooks refuse a device boot or local thread start without room, and a thread above the load line or at Codex's usage limit (`lib/testing/runner/device-room.ts`, `child-start.ts`, `codex-limit.ts`). Wait for room with `bun run room --wait device` or `--wait thread`. Shut devices down.
- `supabase stop` affects every worktree; the edit guard refuses it while one holds the stack. A hook refuses a second stack (`lib/testing/runner/second-stack.ts`). [Reset steps](../../.claude/skills/supabase-live-workflow/SKILL.md#reset-the-shared-stack).

## Work on production

- Only the owner may use production from the root checkout. Once `bun run prod-key:unlink` passes, restore `.env.live-backup` (mode 600), `bun run env:prod`, work, `bun run env:dev`; once that succeeds, delete it. No tests or bulk scripts.
- Owner demo data: `bun scripts/seed-demo-data.ts --target local|dev|prod` (PROD adds `--confirm-prod`) recreates the demo organizations, never the beta partner's; `local` also creates the owner. To sign in to `bun run dev` as one, seed staging with your own `DEMO_MEMBER_PASSWORD` and run `bun run env:dev` first; PROD refuses one.

## Release and rollback

Vercel serves `production` on `app.werk-flow.app` ([decision 0012](../decisions/0012-pull-requests-ci-and-releases.md#releases)).

1. `.github/workflows/release.yml` ships a `main` commit to PROD only after a green full run ([release gate](testing.md#ci)). Weekdays at 03:30 Berlin, `ops/ci-alert.py` in `werk-flow/werkflow-planning` dispatches it (`-f scheduled=true`). A scheduled run ships its starting commit only when `main` moved since `production` and its newest full run, or its own, passed. By hand, when a green `main` should not wait: `gh workflow run release`, then `gh run watch`; `-f dry_run=true` prints a scheduled run's decision and checks a candidate's serving build (step 3). On failure, repair `main` by PR and release again; a rerun is safe.
2. Rollback: `gh workflow run rollback.yml -f dry_run=false` switches the domain to the previous release's build (Vercel Instant Rollback), then redeploys that commit's edge functions. `-f target=<sha>` names an older release, or resumes one whose functions failed; without `dry_run=false` it only names the build. It takes only a build that served production, never older than a `@destructive` migration's release. It never moves `production` or touches the database (migration rule 6).
3. The last job checks production without reading data (`.github/scripts/release-smoke.sh`). If it fails, the coordinator thread, else the owner, runs the rollback (step 2) and reports. A failed rollback opens `CI alert: rollback` for the owner.
4. While the issue `Rollback in place` is open, scheduled releases hold. A release by hand, once `main` holds the fix, closes it.
5. Never roll back the database. Fix forward with a new migration. Point-in-time restore is a last resort, losing every write since the restore point ([recovery](recovery-and-incidents.md)).
