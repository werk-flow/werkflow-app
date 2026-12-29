# AGENTS.md

Reach every other doc through [the docs index](docs/README.md). Do not glob the docs tree.

## Workspace

Four independent Git repositories share the parent `Code` directory.

| Repository | Owns | Read when |
| --- | --- | --- |
| [werkflow-app](docs/README.md) | The product, its tests, infrastructure and releases | App work |
| [werkflow-business](../werkflow-business/docs/README.md) | Offer, avatar, acquisition, beta partner, customer research | Business decisions, commercial promises |
| [werkflow-website](../werkflow-website/AGENTS.md) | Public website and campaign pages | Marketing pages |
| `werkflow-planning` (private) | Plans, issues, the machines' operations scripts | Planned scope, operations |

- Work in the repository that owns the task. Read a sibling's `AGENTS.md` and index first; reading never authorizes a change there. Report missing context, never invent it. The [workspace workflow](../werkflow-business/docs/workflow.md) owns source freshness and machine setup.

## Product

WerkFlow is the operations backbone for German SHK businesses (`Sanitär-Heizungs-Klima`): a TypeScript web app, with a React Native app planned.

- The buyer is the owner of a medium-to-large SHK business. The users are the whole company. Field workers (`Handwerker/in`) set the bar: clear, forgiving, hard to misuse.
- It answers in one place: what work is due, for whom, who does it when, in which state, with how much time, documents and material.
- Phase 1 builds the operational core, Phase 2 AI on its data ([capability map](docs/product/product-capability-map.md)). A feature spec's **Current Product Baseline** owns implemented behavior; a planned capability is not a feature.
- A new feature must cut paperwork, organize the work, or save employees or the owner time. If it does none, raise it with the owner as likely bloat.

## The six virtues

Safety nets first: a lesson gets a check that catches it or a way back, and a new rule only where that is not enough. Each rule has a tier ([decision 0005](docs/decisions/0005-enforcement-ladder.md)):

- **Tier 1** makes the mistake unwritable. **Tier 2** is a check that fails on it. Both are hard rules; change one only with its mechanism and the owner.
- **Tier 3** is a default a reviewer judges. Diverge when it clearly does not fit, and record in the commit body the default, why, what you did instead, and whether the default should change; if so, change the owner doc too.
- Security rules are hard, except virtue 3's two Tier 3 defaults.

Before you write, read "How to work" and "Never" in each owner doc your task touches. A change is done when its "Verify your work" commands pass and each Tier 3 point has a recorded answer.

When a rule is missing, wrong or too costly, raise it with the owner and change rule and mechanism together. A new rule takes the highest reachable tier; existing breaches are fixed now or get a [backlog](docs/technical/enforcement-ladder-backlog.md) row. A fixed defect or kept review finding names the tier of its prevention.

### 1. UI and UX

Owner: the `werkflow-design` skill ([How to work](.claude/skills/werkflow-design/SKILL.md#how-to-work)).

- Tier 1 and 2: registry and tokens only; no raw control, native picker or hardcoded value.
- Tier 2: skeletons match their page. Empty states say why and what next. Failed regions retry. Contrast passes WCAG and APCA. Only keyboard focus shows. One filled primary per view. Forbidden actions aren't offered.
- Tier 3: free composition, scored by the [design rubric](docs/technical/standards-audit.md#rendered-design-acceptance). Controls serve the role's task and next step: fewest clicks, no dead ends or copied shortcuts.

### 2. Performance and immediate feedback

Owner: [realtime and caching](docs/technical/realtime-and-caching.md#how-to-work) and [performance](docs/technical/performance.md).

- Tier 1 and 2: every action answers in its first frame, optimistically except money and recorded time. Creates land in place; only reverts or others' changes jump. Lists read completely (`readAllRows`). No `useTransition`, polling or toast. Daily journeys' lab counts only fall.
- Tier 2 with [backlog](docs/technical/enforcement-ladder-backlog.md) gaps: these checks, and saved results everywhere.
- Tier 3: revisits show the last view, then refresh. Judge journeys, caching and worthwhile wins. Never otherwise buy a lower count with staler data, or raise a budget or timeout to pass.

### 3. Security

Owner: [security](docs/technical/security.md#how-to-work).

- The server establishes identity, organization, role and object permission before every protected operation (`lib/org/action-context.ts`). A test drives the real action with a foreign id.
- Never restrict only in the UI. Never trust an id, organization or role the client sent.
- A migration that creates a table enables RLS, adds policies and grants explicitly. Never grant to `anon`.
- An identity check that cannot complete is a failure, never a sign-out and never access.
- Never export a helper from a `'use server'` module, or send file bytes through a Server Action.
- Never log personal data, codes or provider bodies (`lib/logging.ts`).
- Never write to PROD outside the `release` and `rollback` workflows.
- Tier 3 defaults: whether a permission check fits its operation, and every accepted residual exposure.

### 4. Code quality and maintainability

Owner: [code quality](docs/technical/code-quality.md#how-to-work), with the `typescript-best-practices` skill.

- Tier 1 and 2: no `any`, `!` or `as` assertion. No copied helper or type, dead code or unused export. Rows that change together change in one database function call.
- Tier 3: the smallest clear code for the confirmed outcome, one owner module per domain rule, no abstraction for future scope, a final deletion pass that never removes authorization, validation, audit history or failure visibility.

### 5. Testing and review

Owner: [testing](docs/technical/testing.md#how-to-work).

- Tier 2: never merge without a green `Check`. A test has no sleep, retry, own timeout or unquarantined skip (`eslint-rules/test-hygiene-rules.mjs`).
- Tier 3: each rule at the cheapest boundary that exposes its failure: unit, SQL, component contract or browser journey. A failing test names the broken invariant. Diagnose before you rerun; never rerun until green or weaken an assertion. Whether an assertion proves its clause, a failure's classification, each finding's disposition.

### 6. Documentation

Owner: [the docs index](docs/README.md#how-to-work), with the `writing-for-agents`, `technical-writing` and `unslop` skills.

- Tier 2: `bun run docs:check`.
- Tier 3: a doc holds what code and the database cannot say, each fact in one home, changed with the behavior. No inventory, count, dated narrative, unrequested report, or repository fact in agent memory.

## Ways to hurt yourself

1. **PROD.** Never push to `main` or `production`, migrate PROD by hand, or run tests or bulk scripts against it. Never read its data ([work on production](docs/technical/environments.md#work-on-production)). Live Stripe is PROD.
2. **The shared local stack.** Every worktree uses one Supabase stack. On Windows it runs in WSL Ubuntu; run every command inside Linux or macOS. `supabase db reset` and `supabase stop` hit all worktrees ([work in a worktree](docs/technical/environments.md#work-in-a-worktree)).
3. **Money and time records.** Recorded time, the Zeitkonto, Perioden, payroll exports and prices are money, so their logic is review level 2. Change recorded time only through an audited correction. Never erase history or write into a closed period.
4. **The public repo.** `werkflow-app` is public. Never commit a secret, customer or personal data, or content from `werkflow-planning` or `werkflow-business`. Cite a planning issue as `werk-flow/werkflow-planning#<n>`.
5. **Unresolvable deletes.** Delete with an explicit absolute path, or inside a fresh `mktemp -d` folder. Never `rm` a variable or a relative wildcard (`rm -f logs/*`): `.claude/hooks/refuse-unresolvable-delete.ts` refuses it.

## Hit every surface

Check each UI surface. List applicable ones in PRs.

- **Roles:** `admin`, `buero`, `employee`. Enforce intentional role differences and organization boundaries server-side. Favor defaults over configuration.
- **Web:** phone at 375 px and desktop.
- **[Field app](apps/mobile/e2e/field-flows.ts):** Android and iOS. Use [mobile registry](docs/technical/phone-design.md) controls with native interactions.
- **Themes:** light and dark.
- **States:** empty, loading and error.
- **Copy:** natural German with "du".
- **Captures:** each changed screen before and after (web `@ACCEPT`, both native platforms).

## Decide or ask

- **Decide, don't ask.** Take the clearly better or planned option and keep working. Record it on the epic issue under "Decided without the owner", outside an epic in the commit body.
- Only three kinds go to the owner:
  1. Money, paid services, new personal data or analytics, business scope, commercial promises.
  2. A step only the owner can take: their accounts, credentials and vendor settings, the `approved: list growth` label, the read and merge of a "full stop" or `AGENTS.md` PR.
  3. A high-risk or hard-to-undo decision without a clearly better option, such as a residual security exposure that touches personal or customer data.
- An owner item never stops other work. Post it once under "Owner queue", recommendation first, and ask it in [a question thread](.claude/skills/run-epic/SKILL.md#ask-the-owner) in the same turn.
- Plan kind 3 before the build, for the owner's approval; mid-build is a planning defect.
- The lead accepts screens and copy that follow the design system and the spec; their captures go under "For the owner to look at" and block no merge.
- A legal question follows the rule atop `werkflow-planning`'s legal register.
- **The Willert rule.** Where a wrong SHK assumption would be expensive to rebuild, the plan gives the owner a concrete question for a named role at Willert Haustechnik, the beta partner.
- [Founder roles](../werkflow-business/AGENTS.md#purpose-and-ownership). A business ambition never adds a feature, entitlement or analytics by itself; sales positioning stays out of feature logic.

## Pull requests

A task is a worktree, a branch and one small PR per problem ([decision 0012](docs/decisions/0012-pull-requests-ci-and-releases.md)). [Reviews](docs/technical/coderabbit.md) owns the levels, babysitting and the merge gate.

- Level 0, no behavior effect (docs, comments, agent instructions): your own read.
- Level 1, behavior, the default: `astra-loop`.
- Level 2, security, auth, RLS, a migration, personal data, deletion, time, payroll or money: `astra-loop`, then [the broker's](docs/technical/coderabbit.md#the-coderabbit-queue) external review.

After [the focused tests](docs/technical/testing.md#run-checks-while-you-work), open a draft with the `file-pr` skill, run the level's `astra-loop`, `gh pr ready`, and babysit it with `watch_pull_request` until [the merge gate](docs/technical/coderabbit.md#the-merge-gate) holds. Its thread squash-merges it, unless the merge is the owner's.

## Language

- Everything a user sees, aria labels included, is natural German with real umlauts and `ß`.
- Code, comments, commits and developer docs are English. Route names and database values keep the German domain terms.

Domain terms, each defined by its feature spec: `Auftrag` (work order), `Projekt` (several jobs), `Organisation` (the company boundary), `Anfrage` (customer request), `Einsatz` (dispatched work), `Arbeitsnachweis` (site evidence), `Übergabe` (office-reviewed handover), `Aufgaben` (the task and approval list), `geparkt` (intentionally unscheduled), `buero` (the office role).

## Tools, branches and releases

- Use Bun and `bunx`. Keep `bun.lock`, leave `package-lock.json` as is, add no other lockfile.
- In a worktree, wait for `.t3/setup-done` before you run a script.
- Generated types (`packages/database-types/database.types.ts`) and live Supabase inspection outrank every schema description.
- A schema change follows [the migration rule](docs/technical/environments.md#the-migration-rule): one expand-only migration per PR at most.
- The stack is settled ([decision 0001](docs/decisions/0001-infrastructure-stack.md)). Propose no provider migration without a superseding decision.
- `main` is staging. `production` serves customers. `release` ships a green `main` weekdays by 05:00 Berlin. Use `rollback` to revert ([release and rollback](docs/technical/environments.md#release-and-rollback)).
