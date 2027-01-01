# Code quality and maintainability

This doc owns virtue 4 in `AGENTS.md`: how to reach good code, the deletion pass and the record of review findings. The `typescript-best-practices` skill owns the type patterns. Lint, the compiler and the tests under `lib/conventions/` enforce the mechanical rules; their messages name the fix.

`typecheck` and `check:changed` use TypeScript 7. TypeScript 5 stays for tools that need its JavaScript API: typescript-eslint, Next and source scanners.

## How to work

### Place new code

1. Search for the rule's owner with `git grep` under `lib/` before you write it. A domain rule lives in `lib/<domain>/` beside its `actions.ts`, `types.ts` and tests, as in `lib/requests/`.
2. Put a component under `components/<area>/`, in the folder of its concern, such as `components/auftraege/lifecycle/`.
3. Split by concern before a file or function nears its limit in `eslint-rules/size-caps.mjs`. No hand-written file or function is exempt.

Wrong turn: a copy of a helper or a type in the file that needs it. The copies drift, and `lib/conventions/duplicate-helpers.test.ts` fails on a repeated name or a copied body.

### Share code through a package

A module the web app and the phone app both need lives in a workspace package, `packages/<name>/`, named `@werkflow/<name>` ([decision 0013](../decisions/0013-native-mobile-app.md#monorepo)). `@werkflow/contracts` holds the field sync contract, `@werkflow/database-types` the generated database types.

1. Import a package by its name and an export its `package.json` names, such as `@werkflow/contracts/today`. Add the export when you add a module, and add the package to `transpilePackages` in `next.config.ts`. Its `package.json` declares `sideEffects`: `false`, or the modules whose body does more than define exports. Without it, the bundler keeps every package module a client chunk reaches and the cold start loads more scripts.
2. Keep a package free of the apps. `package/boundary` (`eslint-rules/package-rules.mjs`) refuses an `@/` import, a path out of the package's folder, `server-only`, `next/*` and a Supabase client. Inside a package, import `{ z }` from `./zod` in `@werkflow/contracts`, or from `@werkflow/contracts/zod` in another package.
3. Prove a package through the tests of the code that imports it. `check:changed` runs every unit test that reaches a changed package file, by import or through a fixture it spawns. Knip reports an export no app or package imports.

Wrong turn: a package module that imports an app module for one type. The phone app cannot build that module; move the type into the package.

### Reuse before you write

Before writing code, decide whether it needs to exist. If so, first reuse repo code as the surrounding code does. Next try the platform or standard library, then an installed dependency. Only then write the minimum new code.

| Need | Home |
| --- | --- |
| Validate an id | `uuidSchema` or `isUuid` from `lib/validation/uuid.ts`, in a package from `@werkflow/contracts/uuid`. `z.uuid()` rejects real production ids. |
| Return a result | `ActionResult` or `ActionFailure` in `lib/action-result.ts`. A failure names a snake_case code; extra facts are typed fields beside it. |
| Say a failure in German | `describeFailure` in `packages/copy/src/action-messages.ts`. A shared code has its one sentence there; a surface lists only its own codes. A failure that names facts uses a `FailureSentence`, as `lib/time-tracking/validation-messages.ts` does. |
| "Today", zone, date arithmetic | `packages/domain/src/berlin.ts`; `getBusinessTodayIso` for a business decision. |
| A date or time label | `formatBerlin` and its siblings in `lib/utils.ts`, in a package and on the phone `formatBerlin` from `packages/copy/src/berlin-labels.ts`; `formatLocalCalendarDay` for a picker's local day. |
| Running minutes, a render tick | `liveMinutes` and, for today's, `todayRunningSince` in `packages/domain/src/live-minutes.ts`; `useWallClockTick` in `hooks/use-wall-clock-tick.ts`. |
| Pages and id lists | `lib/supabase/query-batches.ts`. |
| Database shapes | `packages/database-types/database.types.ts`. |
| A page's caller and role | `resolvePageMembership` in `lib/org/page-context.ts`; `OrgRole` in `lib/roles.ts`. |
| A full document load | `loadDocument` in `lib/navigation/document-load.ts`, only after a session, account or organization change. Otherwise the router. |

After you add a module-level helper or an exported type, run `bun run test:unit lib/conventions`.

Wrong turn: the runtime's local date or a hand-written failure type. Both pass review and break at midnight or at the next caller.

### Name and type it

1. Name with full words that read without context. Flatten nested conditions with guard clauses.
2. Parse external data at its boundary (Server Action, route handler, Supabase response) into a named domain type. Declare parameter and return types on every export under `lib/`.
3. Put a rule in a type where it fits: a `Record` over a code union makes a missing case a compile error, as `lib/calendar/messages.ts` does.
4. Narrow a check-constrained text column with `constrainedValue` (`lib/validation/constrained-value.ts`), a `jsonb` payload with `isJsonRecord` or `jsonRecordOrEmpty` (`lib/supabase/json.ts`).
5. Run `bun run typecheck` and `bun run lint <files>`.

Wrong turn: an `as` cast or a `!` to quiet the compiler. The strict flag points at a real missing case; a cast hides a wrong row type until a reader trips over it.

### Write related rows

A user action that changes more than one row, or one row plus its history, audit, stock or link rows, changes all of them in one database function call. A refusal at any step then leaves nothing applied.

1. Copy `supabase/migrations/20261003110000_apply_time_entry_batches_atomically.sql`. The action authorizes and passes only server-resolved values. The function locks the rows, repeats the state checks, raises the action's failure code, pins `search_path`, and grants execute to `service_role` only. A version bump locks its row first and takes the expected version or a retry key; `lib/conventions/database-function-races.test.ts` fails one that does not, a state read before its lock, and names the locks clock and job-project writes need. A function that takes a retry key claims it after its actor check and before any `return`, with `app_private.claim_write_attempt` (`claim_write_attempt_step` from a `security definer` function) and the request as `jsonb`: a repeat then answers the first result, and a changed request raises `attempt_changed`. The same test fails a function without the claim. A true exception says so directly above its statement, in every migration that defines the function: `-- <rule>: <reason> — <why>` (`lib/conventions/sql-reasons.ts`).
2. Call it through `rpcArgs` (`lib/supabase/rpc-args.ts`). Map refusals with `writeRefusalFor` or `rowWriteResultFor` (`lib/supabase/write-refusal.ts`).
3. Keep every side effect of the old sequence: history and audit rows, published-table writes, cache tags.
4. Prove it in SQL as `supabase/tests/closed_period_writes.sql` does: a refused later step changes nothing, success works, a foreign organization is refused, the grants hold.
5. A function that writes a job's visits or team keeps the [job team and visit plan](data-model.md#job-team-and-visit-plan) rules; add the path to `supabase/tests/job_plan_bridge.sql`.
6. Writes that no transaction can join, such as those before and after a mail, stay separate. A `// separate-writes: <reason> — <why>` comment above the action names each write and what holds if a later one never happens (`lib/conventions/related-writes.test.ts`).

A confirm, discard, remove, book or submit of reviewed rows takes the shown revision, preview digest or row ids and passes it to the write predicate (`lib/conventions/reviewed-set-actions.test.ts`). An action with no reviewed set says so above it: `// reviewed-set: <reason> — <why>`. Keep the client’s opening snapshot; compare it under the write’s locks.

A write that depends on a state the action read (a status, a version, a quantity) filters on that state, so a change in between leaves zero rows and the action reports it stale. A save of one key in a shared JSON document sets that key in one call and never writes back the document it read.

Wrong turn: consecutive writes with a compensating delete on failure. The delete can be refused too, by append-only history or an `on delete restrict` reference, and the half-applied state stays.

### Show every failure

A failed read shows a retry (`SectionError`, `RegionLoadError`), never empty data. After mount, a failed refresh keeps the region, its retry and open editors mounted (`lib/conventions/read-error-visibility.test.ts`). A `loggedRead` site maps its error to `load_failed` before any missing-row guard, so „nicht gefunden“ means absence only; the same test refuses a branch on a read's error that answers absence. No read uses `head: true`: its answer has no body, so a failed count reads as none. Read one row with the count and refuse a missing count. A page redirects or picks another view only on a code that names an absence or a refusal (`isWorkAbsent`); any other code is its failed state. A `catch` that only logs names its best-effort reason. A tooling catch that returns success or only logs fails `tooling/no-fail-open-catch` in `eslint-rules/tooling-catch-rules.mjs`. Rethrow, return failure or exit nonzero; a safe fallback carries a `-- reason` comment inside its handler.

### Finish the change

1. Run `bun run unused:check` and delete what it lists. Its second pass also lists an export only a test imports. A deliberate test seam carries `@internal` with its reason.
2. Do the [deletion pass](#deletion-pass-and-review), then the review your [review level](coderabbit.md#choose-the-review-level) requires.
3. Fill in the **Deletion pass** section of the PR: what the pass removed, or "nothing to remove" with the reason.

Wrong turn: code kept for possible future scope. Every later agent reads, maintains and copies it.

## Never

- Use `any`, a non-null assertion `!`, or an `as` or `<T>` assertion (`as const` stays). Only casts the owner accepted as permanent stay, each with its reason beside it. `eslint-rules/type-assertion-ratchet.json` lists them by file and count, and `lib/conventions/type-assertions.test.ts` fails when a listed file holds another number. A typed variable that takes an `any` value asserts too, in tests and scripts as in product code: parse or narrow it (`no-unsafe-assignment`).
- Pass `undefined` into an optional property, or silence a strict flag with a cast or `@ts-expect-error`.
- Write a uuid regex outside `packages/contracts/src/uuid.ts`.
- Write to `console` in product code. Log through `logError`; a component shows the failure.
- Write related rows in consecutive statements, or repair a failed step with a compensating write.
- Copy a helper or a type into a second file.
- Read the runtime's local date for a business decision. SQL calendar decisions use `clock_timestamp()` in `Europe/Berlin`, after the decision's locks. `lib/conventions/database-business-dates.test.ts` refuses direct calendar conversions of session-local or transaction-start clocks.
- Build a React `key` from a mapped or joined collection. A remount for fresh data uses a `resetKey`.
- Exempt or suppress a size limit to fit new code. Split the function.
- Suppress a rule without a `-- reason`.
- Import from `components/` in `lib/`.
- Import an app module, `server-only`, `next/*` or a Supabase client in a package.
- Add a package that a decision or an owner doc bans.
- Add an abstraction for possible future scope.
- Remove authorization, validation, audit history or failure visibility to save lines.
- Rename existing short identifiers in passing. The owner decided this.

## Verify your work

The draft's `Check` runs every static gate, where a lint warning fails like an error, and all unit tests ([testing.md](testing.md#run-checks-while-you-work)). Then do the deletion pass and the review below.

## Deletion pass and review

Both happen before the PR is [finished](boat-budget.md). The PR template records the deletion pass. The review findings and their dispositions live in the PR.

1. **Deletion pass, by the session that wrote the code.** Walk the diff file by file (`git diff --stat HEAD` plus untracked files). For every added file, export, function, branch, state variable, effect, wrapper and dependency, ask whether the outcome survives without it. Delete what does not earn its place. Fold a one-caller helper into its caller. Replace a copy with an import. Record the `git diff --shortstat` line before and after and what the pass removed, in the PR and in the commit's `Deletion pass:` line.
2. **Review, by the PR's [review level](coderabbit.md#choose-the-review-level).** The level sets the review. At levels 1 and 2, `astra-loop` runs in a different session and is the independent review; level 2 adds the external review the broker assigns. Each finding gets one row: the finding, its disposition (repaired, declined with the reason, deferred with its owner) and, for a kept finding, the tier where its prevention landed.

A failed reviewer launch is no review; record it as missing.
