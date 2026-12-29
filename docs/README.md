# WerkFlow docs

Start with `AGENTS.md`; read only what applies. A task adds the **Current Product Baseline** of the spec it changes, and "How to work" and "Never" in each owner doc of a virtue it touches.

## Index

### Technical (`docs/technical/`)

- [architecture.md](technical/architecture.md): runtime shape, Supabase access, auth, organization context, deployment, phone app.
- [phone-design.md](technical/phone-design.md): phone screens.
- [phone-store.md](technical/phone-store.md): phone storage.
- [phone-setup.md](technical/phone-setup.md): Expo, staging address.
- [data-model.md](technical/data-model.md): tenant boundary, roles, concept ownership, history rules.
- [environments.md](technical/environments.md): Supabase, [Auth notifications](technical/auth-notifications.md), env files, R2, credentials, migrations, worktrees, releases.
- [machine-setup.md](technical/machine-setup.md): new machines, background jobs.
- [security.md](technical/security.md): a new route, Server Action, table, privileged function, storage path or provider setting.
- [realtime-and-caching.md](technical/realtime-and-caching.md): cache tags, Realtime, list readers, freshness.
- [performance.md](technical/performance.md): daily journeys, lab tables, skeletons, faster flows.
- [document-storage-and-access.md](technical/document-storage-and-access.md): document bytes, signed URLs, storage paths, access classes, trash, versions.
- [code-quality.md](technical/code-quality.md): writing or reviewing code.
- [testing.md](technical/testing.md): verifying a change, a failed test, a release; a [staging journey](../.claude/skills/staging-journey/SKILL.md).
- [boat-verification.md](technical/boat-verification.md): `test:verify`; [budget](technical/boat-budget.md).
- [integrated-test-state.md](technical/integrated-test-state.md): seeding test state, fixture dates, browser steps.
- [coderabbit.md](technical/coderabbit.md): review levels, babysitting and merging, findings.
- [recovery-and-incidents.md](technical/recovery-and-incidents.md): something lost, leaked or down.
- [problem-report-scrubbing.md](technical/problem-report-scrubbing.md): what a report may carry.
- [standards-audit.md](technical/standards-audit.md): design acceptance, wave audits, [drift-guard.md](technical/drift-guard.md).
- [enforcement-ladder-backlog.md](technical/enforcement-ladder-backlog.md): planned Tier 1 and 2 conversions.

### Feature specifications (`docs/features/`)

Read the spec you change and those it touches. Planned scope: `werk-flow/werkflow-planning`.

- [customers-and-crm.md](features/customers-and-crm.md): Kunden, contacts, sites, Anfragen.
- [jobs-and-projects.md](features/jobs-and-projects.md): Aufträge, Projekte, lifecycle, Arbeitsvorlagen, handovers.
- [calendar-and-resource-planning.md](features/calendar-and-resource-planning.md): Kalender, Plantafel, capacity, Parkplatz, dispatch.
- [employee-management.md](features/employee-management.md): Mitarbeiter, schedules, Urlaub, Krankmeldung, Qualifikationen.
- [time-tracking.md](features/time-tracking.md): Zeiterfassung, corrections, Zeitkonto, Perioden.
- [document-management.md](features/document-management.md): Dokumente, folders, versions, trash.
- [inventory.md](features/inventory.md): Lager, stock movements, job material.
- [service-and-maintenance.md](features/service-and-maintenance.md): Anlagen, Servicefälle, Wartungspläne.
- [commercial-and-finance.md](features/commercial-and-finance.md): prices, billable quantities, handover readiness.
- [ai-automations.md](features/ai-automations.md): AI foundations.
- [automations.md](features/automations.md): Automationen, photo links.
- [problem-reports.md](features/problem-reports.md): reports to WerkFlow support.
- [weekly-numbers.md](features/weekly-numbers.md): Wochenzahlen.

### Product (`docs/product/`)

- [product-capability-map.md](product/product-capability-map.md): dependencies between feature areas.
- [user-flow-catalog.md](product/user-flow-catalog.md): flow ids that tests cite.

### Decision records (`docs/decisions/`)

- [0001](decisions/0001-infrastructure-stack.md): the infrastructure stack.
- [0002](decisions/0002-dispatch-revision-acknowledgement-identity.md): dispatch acknowledgement identity.
- [0003](decisions/0003-dev-prod-environment-split.md): two Supabase projects, committed migrations.
- [0004](decisions/0004-documentation-structure.md): doc structure and word budgets.
- [0005](decisions/0005-enforcement-ladder.md): the three tiers.
- [0006](decisions/0006-testing-architecture.md): local test backend, cloud canary.
- [0007](decisions/0007-independent-test-groups.md): independent test groups.
- [0008](decisions/0008-development-workflow.md): release by push, superseded.
- [0009](decisions/0009-pull-requests-and-ci.md): PRs and CI, superseded.
- [0010](decisions/0010-offline-field-sync-contract.md): offline sync, iOS limits.
- [0011](decisions/0011-ci-profiles.md): CI profiles, withdrawn.
- [0012](decisions/0012-pull-requests-ci-and-releases.md): PRs, CI, review, releases.
- [0013](decisions/0013-native-mobile-app.md): native mobile app.

## How to work

This section owns virtue 6.

### What a doc may contain

A doc holds intent and behavior per role, decisions and their reasons, rules with the path of their mechanism, procedures with exact commands, and limits the owner accepted.

It holds no schema, no list of files, handlers, functions or tests, no count or value a constant holds, no report id, build id or commit hash, and no dated narrative. The code, `packages/database-types/database.types.ts` and live Supabase inspection answer those; point at them.

### Add, change and remove docs

- **Find the one home.** Route the subject through the index and `git grep` a key phrase. Change a statement where it stands; link to it elsewhere.
- **Change** the owning doc with the behavior. Behavior goes in the spec's **Current Product Baseline**, a system rule in its technical doc, a durable choice in a decision record.
- **Add** a doc only when no existing doc can hold the rule, with its index entry in the same change.
- **Remove** a sentence the code says, a rule that no longer holds, or a fact with another home.
- **Budget.** `lib/docs/doc-policy.ts` holds every word budget and exemption. Only the owner changes one. To fit new text, cut text.

### Never

- Add a status line or a review date.
- Describe what you built file by file.
- Stack a new paragraph under the old one instead of rewriting.
- Rewrite an accepted decision record.

### Verify your work

Run `bun run docs:check` after each docs edit. After a checker change, add `bun run test:unit lib/docs`.

## Maintenance rules

`docs:check` checks that:

- every Markdown file under `docs/` has an index entry;
- relative links between docs, links from `AGENTS.md` and the skills, `docs/` paths cited in code, and repository paths `AGENTS.md` names in backticks resolve, heading anchors included;
- an accepted decision record keeps its metadata block and grows only by sections under `## Amendment YYYY-MM-DD: <title>`;
- `.claude/skills` and `.agents/skills` are identical, except `coderabbit-review`, Codex's own;
- word budgets hold.

No check sees a [backlog](technical/enforcement-ladder-backlog.md) row close. Closing an epic or landing a mechanism checks its rows.

### Sibling repositories

`docs:check` reads the sibling clones of the [workspace setup](../../werkflow-business/docs/workflow.md#prepare-a-new-machine) beside the main checkout and never edits them. It checks links both ways, a link back from each sibling's `AGENTS.md`, and that each shared skill equals its werkflow-business copy. A missing clone fails once.
