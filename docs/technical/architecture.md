# Technical architecture

The runtime shape of WerkFlow and the reasons behind it. `package.json` holds versions; the live project and `packages/database-types/database.types.ts` hold the schema.

## Runtime and stack

WerkFlow is a Next.js App Router app in TypeScript with React, Tailwind CSS v4 and shadcn-style primitives. `next.config.ts` enables Cache Components; pages render on the server and stream through Suspense. [Decision 0001](../decisions/0001-infrastructure-stack.md) owns the stack.

- Vercel hosts the app. `vercel.json` pins functions to Frankfurt, next to the Supabase EU database.
- Every server process runs in Europe/Berlin. Vercel and CI start Node in UTC and reserve `TZ`, so `instrumentation.ts` sets the zone before the first request.
- Supabase in the EU provides Postgres (the operational source of truth), Auth and Realtime. Server code enforces authorization; RLS is defense in depth.
- Cloudflare R2 with EU jurisdiction stores document bytes. Browsers move bytes through signed URLs from `lib/storage/r2.ts`, which avoids the Server Action body limit and server egress.
- Profile avatars are the exception: a public Supabase Storage bucket through `lib/profile-avatar.ts`.
- R2 alone is no compliance archive; a separate S3 bucket with Object Lock will hold retention-relevant copies. Railway hosts future long-running workers. Phase 2 AI uses provider APIs with server-side keys.

Never migrate the database, auth or hosting provider, or route file bytes through server compute, without a superseding decision record.

## Application shape

The route tree under `app/` is the authority. `app/(app)/` holds the authenticated shell. Authentication, onboarding, the subscription upgrade and the invite error live outside it.

Route handlers exist for auth callbacks and flash messages, invite redemption, CSP reports, and authorized reads that must stay out of the Server Action queue ([reads outside the queue](realtime-and-caching.md#reads-outside-the-server-action-queue)). They are not confined to `app/api/`. [Security](security.md#add-a-server-action-or-route-handler) owns a new handler.

- **Page shell.** Every authenticated page renders `PageShell`, `PageHeader` and `PageBody`. `PageBody` owns padding and the scroll region. An area with subpages renders the shell and a persistent header in its `layout.tsx`, so the header does not blink. The `werkflow-design` skill owns the UI rules.
- **Tailwind sources.** Tailwind scans an explicit boundary in `app/globals.css`, which keeps build backups and browser evidence out of class discovery. Add a source entry when a new product-code root emits classes.
- **Request edge.** `proxy.ts` replaces `middleware.ts`. It reads the cookie session without validating the JWT and redirects an unauthenticated request for a protected path to `/login`. It is a routing convenience. Authorization lives in `app/(app)/layout.tsx`, the Server Actions and RLS.

## Supabase access model

One client factory per trust boundary under `lib/supabase/`:

| File | Use |
| --- | --- |
| `client.ts` | Browser singleton under the user's JWT and RLS. Carries the Realtime connection. Reads no session from the page URL; `patches/` makes `@supabase/ssr` 0.7.0 honor that until an upgrade to 0.10.3 or later. |
| `server.ts` | Server rendering and Server Actions. Reads request cookies with the publishable key, so RLS applies. |
| `admin.ts` | Service-role singleton that bypasses RLS. Imports `server-only`. |
| `implicit-client.ts` | Browser client with the implicit flow, for the forgot-password form only: the client that sends the recovery email decides the link's flow. |
| `transient-client.ts` | Browser client without a persisted session. The password-change card verifies the current password with it. |

- Server code that uses the admin client establishes identity and authorization first ([security](security.md#trust-boundaries)).
- Membership and role are read fresh on every request ([permission facts](realtime-and-caching.md#permission-facts)). An in-flight request is still a snapshot, so a write that needs atomic authorization reauthorizes inside its database RPC.
- Time transitions use that form: the action validates and calls a versioned RPC that reauthorizes and writes every row in one transaction. Browser clients keep SELECT-only access to the time tables.
- Supabase environment values are read only through `lib/env/public.ts` and `lib/env/server.ts`. The R2 credentials are the exception, read in `lib/storage/r2.ts`.

## Offline field sync

Phone work that starts without signal syncs through versioned JSON route handlers under `/api/field-sync/v1/`, never a Server Action. The handlers accept the session cookie or a bearer token, recheck every permission at replay time, and serve the web app and the planned native client unchanged. Only device storage is web-specific. A page keeps an action that meets no network with a few static lines; the outbox, its sender and its views load only while a phone holds unsent work. [Decision 0010](../decisions/0010-offline-field-sync-contract.md) owns the contract and the iOS limits it designs around.

### How to work

Keep field-sync handlers as adapters: parse the request, resolve the caller, call a domain core and map its result. The web page and Server Action call the same cores as the v1 handler. Tier 2: `field-sync/core-only` in `eslint-rules/field-sync-rules.mjs` rejects imports from `lib/supabase/`, `@supabase/*` and modules with a top-level `'use server'` directive anywhere under `app/api/field-sync/`. It checks static imports, re-exports and literal dynamic imports or `require` calls, resolving local aliases and relative paths.

Start every v1 handler with `refuseOutdatedApp` (`lib/field-sync/app-version.ts`), which asks a phone app below its platform's minimum version to update. Tier 2: `lib/field-sync/app-version-http.test.ts` walks the route files and fails on a handler without it. A `HEAD` handler of its own answers only `405`. Never decide access by an app's version: a request without the headers passes.

### Never

Do not put database access or domain rules in a field-sync handler.

## Phone app

The Expo app in `apps/mobile` shares a Bun workspace with the web app and `packages/*` ([decision 0013](../decisions/0013-native-mobile-app.md#monorepo)). It imports shared code only from a package.

- **One React.** The Expo SDK pins React, and the web app follows that version. `lib/conventions/one-react.test.ts` fails on another version or a second installed copy, so an SDK upgrade raises React in both apps in one change.
- **Native configuration** lives in `apps/mobile/app.config.ts` and config plugins, own native code in `apps/mobile/modules/`. `expo prebuild` generates `android/` and `ios/`, which git ignores. A patch cannot reach React Native's compiled iOS code.
- **Variants.** `APP_VARIANT` selects `development` (default), `staging`, `production` or `test` and its [Expo channel](phone-setup.md#expo). `apps/mobile/src/variant.ts` binds each public app id to its backend and Supabase project. Only production reaches PROD. Test reaches only the stand-in. A missing publishable key blocks builds but allows configuration checks.
- **Version.** Use `expo-application` for the installed version and build number. `Constants.expoConfig` describes the running update.
- **Artwork.** After a web logo or background token change, run `bun scripts/phone-artwork.ts`. Only production has no dots. Keep the Play images out of imports and native config.
- **Routes.** Expo Router with typed routes under `apps/mobile/src/app/`: Heute and Mehr (`src/destinations.ts`), each with its own stack, and the clock (`uhr.tsx`), a sheet over any screen. The app draws its bar and header itself, alike on both phones ([decision 0013](../decisions/0013-native-mobile-app.md#amendment-2026-12-22-one-look-on-android-and-iphone)). [The phone app's design](phone-design.md) owns what screens and controls must do. `bun run mobile:typecheck` generates the route types, then type-checks; `bun run typecheck` runs it too.
- **Colours and corners.** A class names a role of `packages/design-tokens/tokens.css` (`bg-card`, `rounded-md`), and uniwind sets its light or dark value with the system. A native part that takes no class, such as a symbol, reads the role through `useRoleColor`. The values are the web app's: when `lib/ui/design-tokens.test.ts` fails, change `tokens.css` to the value it names from `app/globals.css`.
- **Fonts.** `apps/mobile/fonts/` holds the original files with their licences; only Lucide's symbols are drawn again, by `lucide-font.py`, at the web's line width. The `expo-font` plugin builds the fonts into the app, so another weight is a native change. React Native passes no font down, so `Text` and `Heading` (`src/components/ui/text.tsx`) name it for every text. A symbol comes from `Icon` (`src/components/ui/icon.tsx`), which draws it from Lucide's font: add its code point there.

### Sign-in and session

The app signs in at Supabase Auth itself and owns its session (`apps/mobile/src/session/`). `supabase-js` only carries the calls: with its own storage it deletes a session on answers that do not end one, such as a rate limit, and it renews in the background.

- **At rest.** `session-store.ts` writes the tokens, the confirmed organization and the server's last answer about the person into a file, encrypted with AES-256-GCM. The key lies in `expo-secure-store`, leaves the phone in no backup and is new with each sign-in. A file without its key means signed out. If the phone can delete neither, the sign-in screen says so, and „Erneut versuchen“ and each return to the app repeat the deletion. If the phone stops the app before the deletion ran, a mark keeps the ended session closed ([phone store](phone-store.md)). If a later write fails, the phone forgets the stored session, and the next start asks to sign in.
- **Renewal** runs before a request that needs it, once for all that wait, and only while the app is open. The phone accepts a membership list only during the foreground visit in which it sent that request. A retry sent after the person returns counts for the new visit. For an earlier or background request, the phone checks again while the session lives. A refusal can end it immediately.
- **Requests** go only through `src/api/field-sync-client.ts`, bound to person, organization and sign-in. When that binding ends, the client cancels requests and ignores late answers, so nobody sends another's work. Persist person and organization with work. Each request carries the embedded platform, version and build number (`running-app.ts`).
- **Choosing an organization** (`chooseOrganization`) requires confirmation from `/me` before switching. The tokens stay. A new binding isolates each organization's work even on return. The newest tap wins, including a tap on the current organization. If another list was confirmed while a replaced choice was in flight, the phone discards its answer. After a list or a `forbidden`, it checks access again once any running check finishes.
- **What ends a session:** Auth refuses the refresh, the server refuses the renewed token, or it answers `forbidden` to `/me`, which names no object. A `forbidden` for one object asks `/me` first. An organization in its answer that nobody chose ends the session too, also after a restart. Only a 4xx with Auth's own code and the server's whole verdict count (`auth.ts`, `field-sync-client.ts`).
- **What does not:** no network, a 5xx, a redirect, a page that is not the contract's answer, an answer about another person. The app says so under the header and offers „Erneut versuchen“.
- **The gate** (`src/app/_layout.tsx`) mounts no routes without a session, even through links or back. On [`update_required`](../decisions/0013-native-mobile-app.md#amendment-2026-12-24-an-app-the-server-no-longer-answers) only the update screen and `/me` remain. Check `session.isOutdated()` before taking or sending work. Set `storePages` in `src/variant.ts` at listing. Until then, the screen offers help.

### The store

[The phone's store](phone-store.md) encrypts today's visits and work packs.

### Make a development build

A development build is a debug build with Expo's development client that loads its JavaScript from Metro.

- **Android**, on Linux or macOS with the Android SDK, JDK 17 and an emulator, which needs hardware virtualization (`/dev/kvm` on Linux): `bun run mobile:android`. It runs `expo prebuild`, builds with Gradle inside the workspace lock, installs the app and starts Metro.
- **iOS**, on macOS with Xcode: `bun run mobile:ios`. A simulator build needs no signing and no Apple account; a build for your own iPhone signs with a free Apple ID in Xcode.
- `bun run mobile:start` serves JavaScript to a development build that is already installed. Start it with the `APP_VARIANT` the build has.
- After you change `APP_VARIANT`, `scripts/mobile-run.ts` refuses the earlier build and names the needed prebuild.

netcup has no `/dev/kvm` and is no Mac, so it runs neither emulator. There, run `mobile:typecheck`, `mobile:test` and lint, and prove a device change on GitHub's runners.

### Run the app on a device

`bun apps/mobile/e2e/run.ts <android|ios>` builds and installs the self-contained `test` Release app, checks permissions, and starts the stand-in server. It runs every Maestro flow in `apps/mobile/e2e/flows/`, on Android with both navigation bars. After `today-offline.yaml` it checks [store](phone-store.md#verify-your-work) encryption. No account or secret is needed. Android uses the template's public debug key. The simulator needs an ad hoc signature for Keychain access.

- **One flow.** `bun apps/mobile/e2e/run.ts <android|ios> --no-build apps/mobile/e2e/flows/<flow>.yaml` runs it on the app you built last. Run `bun apps/mobile/e2e/tools.ts maestro` once before, which installs the pinned Maestro; it needs Java 17.
- **The device.** Use an attached Android device, emulator, or booted simulator. Otherwise the runner starts the pinned emulator (`bun apps/mobile/e2e/tools.ts emulator`, x64 Linux with `/dev/kvm`) or the newest runtime's first iPhone. The pinned emulator stays offline to prevent Google updates. It treats touches under 1.5 s as taps even during slow starts. Your device keeps its settings. On a new device, `apps/mobile/e2e/steps/keyboard-ready.yaml` types until the keyboard stops dropping letters.
- **iPhone driver crash.** The job restarts the simulator and Maestro once from the interrupted flow only when the driver exits on `kAXErrorInvalidUIElement` in XCTest. App crashes, keyboard and earlier failures stay red. The job and nightly summaries name the run and flow. Remove this exception when Maestro fixes mobile-dev-inc/Maestro#3538 or reaches version 3.
- **The stand-in server** (`apps/mobile/e2e/stand-in.ts`) plays Supabase Auth and field sync. Each person gets one answer (`gesperrt@example.com` gets `forbidden`). Flows set signal, refusal or update for everyone through `/stand-in/network`. Answers pass `@werkflow/contracts`. `apps/mobile/src/stand-in.test.ts` runs the session against it without a device. Start it with `bun apps/mobile/e2e/stand-in.ts`. Android also needs `adb reverse tcp:4698 tcp:4698`.
- **A flow** finds screens by `testID` and controls by accessibility label, never by position or colour.
- **Add a flow (Tier 2).** Name its file and each screen it needs in a row of `apps/mobile/e2e/field-flows.ts`, and tag the file with that row's id only. Every flow file and every screen of the app needs a row. On Android and on iOS the file asserts something visible, and one of the row's files asserts each screen, outside the shared steps. `lib/conventions/field-flows.test.ts` names what is missing.
- **Permissions (Tier 2).** Release builds must match the Android permissions and iOS usage descriptions in `apps/mobile/e2e/permissions.ts` exactly. Each entry needs a reason. Keep the camera and microphone optional so Google Play offers the app on devices without them.
- **Logs** are in `.agent-logs/mobile/<platform>/`, and in the job's evidence when it fails.

CI splits flows across devices. When a change reaches the app, the merge queue requires every Android part to pass with three buttons. Only `shell.yaml` repeats with gestures.

- **What selects Android.** `lib/testing/selection/device-selection.ts` checks the app, workspace packages it imports, its installed dependencies in `bun.lock`, and the job's workflows, actions, and scripts. Changes to `app/api/field-sync/**`, `lib/field-sync/**`, `lib/org/action-context.ts`, or `supabase/migrations/**` alone skip Android. The flows use the stand-in server and the shared contracts.
- **Every night on `main`**, `nightly.yml` calls `mobile.yml` for Android, iPhone and the native modules' host tests. A failure triggers the nightly alert. Only the nightly saves the compiler caches. The web release waits for the full run, which skips both phones.
- **Before merge**, a PR that changes a screen or anything specific to iPhone runs the iPhone job itself. A failure that the log proves to be the simulator's does not hold it. Push a temporary branch whose workflow calls `mobile.yml`. While you diagnose, pass `platform: android` or `platform: ios`. To keep screenshots without a second build, pass `keep_evidence: true`. Run once on the finished head, then delete the branch. In a stack, run each pull request's own head: a run of the stack's top also holds fixes that land later.
- **Before the app reaches a customer's iPhone**, the iPhone job must pass on the exact commit you ship.

### Native changes

Each device job compares Expo's runtime before prebuild with the app's [native fingerprint](../decisions/0013-native-mobile-app.md#release-and-versions). A new fingerprint on `main` blocks updates until the next store build.

- **The labels.** `Native Change` means the pull request changes the Android or the iOS fingerprint. Hold it, and merge such pull requests as a batch right before a store build. `Native Change: unknown` means a native input changed and no valid result says whether a fingerprint did: the run failed, was cancelled, or left no readable result. Treat it as a native change until a rerun of the failed jobs, or a new head, settles it.
- **No label** means "no native change" only beside a finished `Native fingerprint` run on the head. The check `Native change: <platforms>` repeats the result on every head, and a failed one is red. Before the app's first store build, neither label holds a merge.
- **The check** (`.github/workflows/native-fingerprint.yml`) compares the staging and the production app with the base, Android on Linux and iOS on macOS, and its summary names the changed sources. It is information, so `Check` does not read it. `lib/mobile/native-change.ts` names the files that start it.
- **The label workflow** (`native-change-label.yml`) runs from `main` with the one token that writes. It never checks out or runs the pull request's code, and takes the pull request and its head from GitHub. A change of it or of its script takes effect only after the merge.
- **What counts** is Expo's default plus `apps/mobile/fingerprint.config.js`: the content of native packages, so a patch counts, and the packages that write `android/` and `ios/`. Expo leaves a source out without a word when reading it fails; the check fails then.
- **On your machine:** `bun scripts/ci/native-fingerprint.ts <android|ios>` compares `HEAD` with its first parent.

### Never

- Edit or commit `android/` or `ios/`. Change `app.config.ts` or a config plugin.
- Put a secret into the app's configuration or an `EXPO_PUBLIC_*` value.

## Authentication and organization context

After sign-in a user enters the app, or onboarding without an organization. A cookie stores the active organization. Field sync can select it through `X-WerkFlow-Organization`, under the [organization selection rule](security.md#requests). The roles `admin`, `buero` and `employee` differ on purpose: employees get simple, focused flows; Admin and Büro get overview and control.

## Data, caching and freshness

The [conceptual data model](data-model.md) owns the domain model. Keep no column-by-column schema in docs.

The app caches a few identity-keyed reads across requests, reads everything else per request after authorization, and uses Realtime events as signals to read again. Add no client fetching or polling where server rendering, invalidation and the Realtime hooks serve. [Realtime and caching](realtime-and-caching.md) owns the rules.
