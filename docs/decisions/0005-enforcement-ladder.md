# 0005 — The Enforcement Ladder

- **Status:** accepted (2026-08-27) — the open conversion backlog lives in [enforcement-ladder-backlog.md](../technical/enforcement-ladder-backlog.md)
- **Date:** 2026-08-27
- **Owner:** Product owner (Tamay)
- **Affects:** lint config, harness helpers, incident log, docs

## Decision

Every learned lesson — a diagnosed incident, an accepted review finding worth keeping, a rule agents keep violating — is pushed up a three-rung ladder before it may rest as prose:

1. **Tier 1 — make it unwritable.** Change the architecture so the mistake cannot be expressed: wrap the dangerous primitive and remove the raw form from reach, encode the invariant in a type, scope the tool so the wrong command does nothing.
2. **Tier 2 — make a check catch it.** A lint rule, unit test, runner or preflight check, or `docs:check` extension that fails on violation. The error message names the incident or doc that motivated the rule, so the why travels with the no.
3. **Tier 3 — prose.** Docs, skills, comments. Legitimate for judgment calls no mechanism can encode, and as the temporary first home of a lesson still awaiting its climb.

## Rules

- Prose is where a lesson starts, not where it is allowed to end. Every recorded prevention (incident log, review disposition, slice record) names the tier it landed on; a prose-only prevention states why Tier 1 and Tier 2 are unreachable.
- A doc or skill rule that gains enforcement keeps its prose home and states the mechanism ("enforced by …"), so readers know violation is caught and can find the check.
- A comment is advice attached to one place: it protects only the lines it sits on. A hazard worth a comment is a hazard worth a rung.
- ESLint flat config replaces `no-restricted-syntax` per file instead of merging it; the rule sets in `eslint.config.mjs` are therefore composed from shared selector arrays, and a new restriction is added to a set, never as a lone partial block.

## Why

On 2026-08-27, four full certifications failed at the final boundary because a harness helper called `signOut()` with the default global scope — while a comment beside two older helpers documented that exact hazard ("deliberately no signOut: the default scope would revoke the user's other sessions"). The knowledge existed, in prose, 2,000 lines from the decision point, and did not travel. The same shape produced the UI regressions that forced the 2026-08 UI/UX consolidation: the canon existed as a skill while the raw primitives stayed reachable. What actually held was the consolidation's final move — hard lint errors for native inputs and toasts: the 2026-08-27 audit found those rules at zero violations months of work later.

## Initial adoption (2026-08-27)

- Tier 1: `withRoleClient` wraps harness RLS sign-ins with scope-local cleanup; every app `signOut` carries an explicit scope; `lib/supabase/admin.ts` is `server-only`; `bunfig.toml` scopes `bun test` to `lib/` so browser specs only run through the repository runner; `app/globals.css` honors `prefers-reduced-motion` globally.
- Tier 2: composed rule sets in `eslint.config.mjs` — auth scope, production project-ref quarantine, Realtime ownership (channels, auth listeners, focus/visibility catch-up, with a frozen legacy allowlist that may shrink, never grow — it reached zero and was deleted in platform-hardening Stage B, 2026-08-28), the UI registry bans (now including `details`/`summary`), the styling canon (radius scale, arbitrary hex classes, gradient syntax), and `no-console` — plus the `typecheck` package script.
- Tier 3: this record, the ladder rule in `AGENTS.md`, and the tier column in the incident log.

The three-part audit (code comments, docs, skills) that seeded this adoption produced a substantially larger conversion backlog; it lives in [enforcement-ladder-backlog.md](../technical/enforcement-ladder-backlog.md) and feeds the Realtime/testing consolidation phase planned after P1-17.

## Amendment 2026-09-05: current enforcement labels and follow-up ownership

The consolidation named above completed in the platform-hardening phase. Remaining conversions stay in the living backlog for later work.

Apply the tier definitions to the mechanism, even where historical run records used a different label. Runtime routing checks, certification preflight, and an exclusive-lock check are Tier 2 because they reject an attempted operation. A type or API that removes an invalid state is Tier 1. A rule awaiting an achievable check is temporarily Tier 3 with an open conversion, not a claim that enforcement is impossible.

## Amendment 2026-09-25: design judgment and evidence

A mechanically checked rule proves only its named invariant. Radius, token, overflow and focus checks cannot decide whether an operational screen is well composed or intuitive. Tier 3 rendered review remains a required acceptance activity for major UI changes under [standards audit](../technical/standards-audit.md#rendered-design-acceptance). Promote repeatable geometry or interaction defects to Tier 1 or Tier 2; preserve the design judgment and its observed evidence. Adding more checks is not itself an improvement if they freeze an unaccepted design or make tests dictate product behavior.

## Amendment 2026-10-02: hard rules and defaults

The owner decided this on 2026-10-02. A Tier 1 or Tier 2 rule is a hard rule: its mechanism enforces it, and changing it means changing the mechanism in the same change, with the owner. A Tier 3 rule is a verified default. An agent may diverge when the default clearly does not fit, and records the default, the reason, what it did instead and whether the default should change. Each virtue's owner doc lists its rules as a checklist with one mechanism per item, and `docs:check` verifies that every named mechanism exists. `AGENTS.md` owns the wording and names the place where a divergence is recorded.

## Amendment 2026-10-17: accepted text restored

A decision record is immutable once accepted. The overhaul commit `20c9ca8` of 2026-10-05 rewrote one accepted line of this record in place, because its link pointed at a record that Git alone keeps. The rewritten line under "Initial adoption" supersedes it; the accepted text was, with the dead link target in backticks:

> The consolidation named above completed in the platform-hardening phase (`../plans/phase-1/consolidation-2026-08/platform-hardening.md`). Remaining conversions stay in the living backlog for later work.

From this amendment on, `docs:check` refuses any change to a decision record other than a new dated amendment section at its end ([decision record growth](../README.md#maintenance-rules)).

## Amendment 2026-11-28: safety nets before rules

The owner decided this on 2026-11-28: "safety nets, not guardrails". A lesson first gets a net, a check that catches the mistake or a way to roll it back, and a new rule of any tier only where a net is not enough. `AGENTS.md` states this above the tiers. A prevention record names the net it landed, or why none fits.

The 2026-10-02 amendment said `docs:check` verifies that every named mechanism exists. It verifies that every repository path `AGENTS.md` names in backticks exists (`lib/docs/inline-code-paths.ts`). A mechanism an owner doc names only in prose stays a reviewer's check.
