# Caller identity

How the server learns who is asking. [Security](security.md) owns the rules; this doc owns the check behind `getAuthenticatedUser` and what one request may reuse.

## Confirming the caller

`getAuthenticatedUser` (`lib/data/cached.ts`) asks the database first. `public.confirm_caller()` runs with the caller's own token and returns their id, their email address and their memberships with effective access. That is one request instead of two.

It can only confirm. On every other result, `getUserFromAuth` asks Supabase Auth, which alone decides between signed out and failed:

| Result of the function | What happens |
| --- | --- |
| Confirmed | The caller is known. Membership, role, object and lifecycle checks follow as always. |
| Not confirmed (null, or the Data API refused the token) | Auth decides. If Auth accepts the caller, the server logs `Auth accepts a caller confirm_caller does not`. |
| Failed | The server logs `Caller confirmation failed`, and Auth decides. If Auth fails too, the check is a failure: `AuthUnavailableError`. |
| Not asked: no session, or no compared Auth version | Auth decides. |

- The Data API verifies the token's signature. The app never decodes a token to trust it, and the function takes no argument.
- The function is `security definer` because `authenticated` can read neither `auth.users` nor `auth.sessions`, and an employee not their own `employee_records` row. It reads the rows of the token's own person only. Its search path is empty, and only `authenticated` executes it.
- The identity and its memberships live for one request. A Server Action passes the identity object on; the next call asks again.

`supabase/tests/caller_confirmation.sql` proves each condition. `tests/audit/security/caller-identity.spec.ts` sends real tokens to the function and to Auth, and proves the fallbacks in the app.

### When to ask Auth directly

Call `getUserFromAuth` where a change rests on the identity alone, with no membership check behind it: a new email address, account deletion, a new organization, a join request. `lib/security/server-action-authorization.test.ts` fails on such an action that uses the usual check, unless `USUAL_IDENTITY_CHECK_ACTIONS` gives the reason.

## Supabase changes Auth

The function repeats the refusals of Auth's `GET /user`. A release can add one, so the function runs only beside the versions in `COMPARED_AUTH_VERSIONS` (`lib/auth/caller-confirmation.ts`). Each server instance reads the running version in the background, at most once a minute, and trusts an answer for five minutes. An unknown, old or unlisted version sends every check to Auth: slower, never less strict. This fact describes the Auth service, not a person or a permission.

`Production alert: handled failures` ([runbook](recovery-and-incidents.md)) shows a new label from this module. For `Auth version not compared with confirm_caller`, the code is the new version:

1. In `supabase/auth`, compare the new release with the newest listed one: the middleware of `GET /user` in `internal/api/api.go`, what it calls in `internal/api/auth.go`, `UserGet` in `internal/api/user.go`, and `FindUserByID`, `IsBanned` and `FindSessionByID` in `internal/models`.
2. For each new refusal, add its condition to the function in a migration and its case to both tests.
3. Run both tests against that version, then add it to the list.

For `Caller confirmation failed`, a column the function reads probably changed. The app keeps working through Auth until a migration repairs the function.

## Read-request authorization reuse

A GET handler may share the identity and membership reads of one request through `lib/data/read-request-cache.ts`.

- Never wrap a Server Action or a mutation. Never pass caller-supplied authorization context into a `'use server'` export.
- An organization a handler takes from the request must equal the resolved active one.
- The privileged profile lookup reads through the caller's RLS on every call.
- A new consumer extends `lib/data/read-request-cache.test.ts`. Job-access facts share one read per render or GET scope (`lib/jobs/job-access-reads.ts`) and read fresh in a Server Action.

Membership alone authorizes no retained data of a removed employee; clock-state reads check current membership themselves.
