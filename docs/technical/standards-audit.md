# Audit a wave and accept a rendered design

Two procedures the virtues refer to. A gate proves only its registered assertions on the inputs it ran on. Reusing a shared component does not prove the caller composes it well. An earlier audit is evidence for its date only.

## Rendered design acceptance

Tests do not establish that a screen is clear, well composed, or fit for daily SHK work. That judgment is Tier 3 and required evidence. For a new major screen or a substantial redesign:

1. In the slice record, name the role, the main task, representative data and the viewports. State the action hierarchy and what the user must see without opening another panel. Use realistic names, long labels, crowded schedules and exceptions, not only empty states.
2. Read the reference set and record the pattern you adopt and why. Existing WerkFlow pages are not automatically the target.
3. Render one representative composition before you extend it. Compare hierarchy, toolbar height, density, typography, alignment, reading order and space for content. A change that follows the design system and the spec needs no approval. A new visual direction with real alternatives is a kind-3 decision ([Decide or ask](../../AGENTS.md#decide-or-ask)): put a concrete rendered proposal into the plan the owner approves.
4. Review the result in the browser with the named roles, themes, viewports and states. Exercise the main task, the keyboard path and error recovery. A screenshot does not prove an interaction; a passing click test does not prove visual quality.
5. Have the result scored with the [design rubric](#design-rubric). Record revision, route, role, data state, theme, viewport, artifact location, scores and findings. A loading screen, failed capture, login page or connection error is missing evidence, never a pass. Check the affected captures again after a visual repair.
6. Put accepted shared choices into tokens, primitives and the `werkflow-design` skill. Add a geometry, interaction or screenshot check only where it protects an accepted invariant. Never keep a baseline of an appearance the owner rejected.

The lead accepts the result once steps 4 and 5 hold and the screens and copy follow the design system and the spec. Outside an epic, the PR's own thread is the lead. The lead posts the captures under "For the owner to look at" on the epic issue ([Decide or ask](../../AGENTS.md#decide-or-ask)). Outside an epic, the PR's Screenshots section links them. The owner's look blocks no merge, and a screen the owner rejects later is a new change.

Each visual and interaction finding needs an explicit disposition. Visual polish cannot waive security, keyboard access, data integrity or response time. A browser review that could not run leaves the design unverified.

### Design rubric

The rubric scores what no check can: whether a screen is clear, coherent and fit for its role. A failing Tier 2 check fails the screen before scoring.

**Sheet.** One per capture set: routes, roles, viewports, themes and states, the main task of each screen in one line, the captures before and after, and the reference set. A wave scores its whole capture set each round; per-screen sheets serve the baseline and a wave's final round.

**Scale.** Each criterion gets 1 to 10, half points allowed. The anchors stand on the even points. A 2 means broken for that criterion: unreadable, the wrong task first, or text a German speaker would not write.

| Criterion | 4 | 6 | 8 | 10 |
| --- | --- | --- | --- | --- |
| Typography | One size step; labels outweigh headings; several heading looks | A scale exists but is used unevenly | Three or four clear steps; tabular numbers where values compare | Type alone carries the structure |
| Hierarchy | Two or more elements claim first place | The primary action is findable but not first; secondary actions as loud | One primary action leads; secondary actions recede; status sits where the eye scans | The order of attention matches the task order at both viewports |
| Spacing & density | Too sparse, or fields of equal weight crowd | Fits the desktop, wastes or crowds the phone | Right for the role at both viewports; long names and real data hold | Shows what the role needs without a click, and nothing else |
| Color & contrast | Gray and colorless, or color as decoration; status colors disagree between areas | Color mostly on the primary action, with stray decorative uses | Each color means one thing across the app; status from the one map; every pair passes its contrast check | Color carries meaning at a glance; both themes look intended, not inverted |
| Iconography | Icons decorate or mismatch in size and weight | One set, but icons where words read faster, or missing where they help | One set and stroke; icons only where they speed recognition | An icon means the same everywhere and reads with its label as one system |
| Consistency & polish | The same job uses different controls; several card or heading looks | One look per element, with stray misalignment or one-off spacing | One radius family, one card look, one heading scale, the same control for the same job | Nothing left to align at full size |
| Clarity | Boxes wrap most sections, nested two deep; the eye finds no start | One frame, but boxes stand in for structure; regions compete | Space and type separate regions; boxes only for separate objects; a clear start | One obvious path from the title to the main task; no filler sentence |
| States & surfaces | A state is missing or generic: a blank load, a bare empty line, an error without retry | States exist, but a skeleton draws another shape or an empty state only says nothing is there | Empty, loading and error say why and what next; light and dark look intended; 375 px holds | Every state reads as designed for its moment, with long data and on the phone |
| Role fit | Another role's layout: the worker gets the office table | The right content in the wrong order for the role | Built for the role's main task; rare controls tucked away | The role finishes its main task faster than in any reference |
| Task flow | The only way forward is back; a figure leads nowhere; the main action sits where nobody looks | The task finishes with extra clicks or a detour through another page | The journey takes no more clicks than its reference; figures lead to the next step; the phone's primary action is in thumb reach | The next step is always where the eye ends; no click left to cut |
| Copy and voice | Translated or technical wording, jargon, ids | Correct but stiff; a button names a state, not an outcome | Natural "du"; buttons name outcomes; empty states say why | Reads as if a colleague in an SHK office wrote it |

**Scorers.** Opus 5.5 and GPT 6.1 Sol, each a fresh instance at high effort that works read-only, with the sheet, the captures and the reference set and nothing from the build thread. Sol scores first; Opus scores once Sol passes, and both must pass on the same commit. Where they differ by 4 or more on a criterion, a third scorer scores it and the median counts.

**References in the panel.** Two reference products are scored in the same round on the same criteria; a round without them does not count. They set the bar, never the look. The set lives in `werkflow-planning`, and no image of it enters this repository.

**Color.** Every scorer's brief says it: a gray, colorless result is a failure, and it scores 4 or less on Color & contrast.

**Task flow.** The lab test of each daily journey (`lib/testing/journeys.ts`) counts its clicks from the start screen it opens to the usable result (`lib/testing/journey-clicks.ts`): each pointer press, each browser back, and each text field the user must click into before typing. Typing and keys count nothing, and the navigation to the start screen stays out. `lib/testing/journey-clicks.json` holds the references, a [shrink-only list](testing.md#grow-a-shrink-only-list): a count above its reference fails, and a count below it fails until the pull request lowers the entry. The same probe fails a dead end, a screen whose only way forward is back. It reads the topmost open dialog, else `main`, on the usable result and whenever the user leaves by a back control or the browser's back. A back control is a breadcrumb link, a dialog's close control, or a control named „Zurück“, „Schließen“ or „Abbrechen“.

**Pass.** Provisional: a mean of 8 or more from each scorer, with no criterion under 6. After the first three council rounds the owner decides between this and every criterion at 8 or more. Scores go into the wave's record in `werkflow-planning`, one row per criterion, with a line of reason for each score under 8.

### Captures

The skeleton sweeps give a record page's record a name of ordinary length, the median of the made-up company's names of its type (`layoutNames` in `tests/audit/support/layout-fixtures.ts`); every other layout audit keeps the long world names, which prove that a title wraps at 375 px. Recollect the skeleton baseline after recorder or ordering changes. `bun run test:runs compare-skeletons <left-run-key> <right-run-key>` compares retained geometry key sets, including passing runs. Report changed keys before pushing. `lib/testing/skeleton-geometry/excluded-routes.json` excludes whole routes for every role and tab, with a trailing `/**` every route below too, and can only shrink. Zeiterfassung and its subpages wait for their Phase 3 composition fix: the shared layout's read suspends without a page skeleton, optional server fallbacks differ from client loading frames, and late-mount reads make measurement order unstable. Excluded cases remain inventoried. An area whose every case is excluded runs no round; `lib/testing/spec-support/skeleton-geometry-cases.test.ts` asks for its rounds back once one is measured again.

- Add a set as one file, `tests/audit/support/acceptance-sets/<set>.ts`, named after its id: it calls `acceptanceSet` once, cites the `werk-flow/werkflow-planning` issue it serves, if any, and holds the records it seeds. Delete the file when its review ends: once every issue and owner review that cites it has closed, or, when its PR is its only review record, once that PR closes. The images stay in their run directory and the planning copy. `lib/testing/spec-support/acceptance-groups.test.ts` caps the open sets, because one browser job runs them all. Run `bun run test:audit:focused --grep "@ACCEPT <set>"`. The fixture writes an image only of a ready screen. On an app page that includes the live reads that land after the page body without a skeleton, such as the nav's badge counts (`settleLiveShell`); a visual reference waits the same way.
- To judge a screen with real-looking data, open it in the made-up company: `bun run test:audit:focused --grep "@ACCEPT shk-betrieb <screen>"` seeds one SHK company on an ordinary working day, proves that the screen shows its data and writes its images. `tests/audit/support/company/screens.ts` names every screen, its role, the data it must show and the regions that stay empty. Add a screen there, its data in the area files beside it. `lib/testing/spec-support/company-screens.test.ts` fails when an inventoried route has neither a screen for its role nor a reason in `SCREENS_WITHOUT_DATA`. Run locally with `KEEP_WORLD=1` to keep the company and open any other page by hand: sign in with the run's KI accounts (`kiOrganizationFor` in `tests/golden/support/db/ki.ts`), then delete it with `bun run test:runs cleanup <run-key>`.
- With a Boat key the capture runs on a Boat machine and brings its images back to the same folder; start no test server for it. To capture on the workstation on purpose, run `bun run test:server local`, then the capture with `WERKFLOW_VERIFY_LOCAL=1` ([focused runs on Boat](boat-verification.md#focused-runs-on-boat)).
- The rounds over the whole inventory (`tests/audit/support/acceptance-rounds.ts`) run as one group per dialog opener module, plus `pages` and `standalone`: `bun run test:verify --group audit:visual:acceptance:customers`. A focused run takes one spec file, so `--grep` a round with a capture id.
- A capture id ending in `-loading` or `-error` captures that state.
- Capture a changed screen before and after the change, so the reviewer judges a pair.
- Images land under `.agent-logs/playwright-runs/<run>/acceptance/<set>/`. Only a capture whose entry in `acceptance/index.json` says `passed` is evidence. Cite it as `` `capture:<run-key>/<set>/<capture>-<width>-<scheme>` ``.
- An image shown in a PR goes to the `pr-screenshots` prerelease ([file a PR](../../.claude/skills/file-pr/SKILL.md)), never into a branch.
- `.github/workflows/pr-screenshots.yml` deletes a PR's images when it closes. Commit a capture for the owner to look at to `werk-flow/werkflow-planning`, which is private, and link that copy.

### Hold each screen to Grundlagen and its pattern

The drift guard (`lib/testing/drift/`, `tests/audit/support/drift/`) holds every company screen to the Grundlagen sheet and the page part picked for it (werk-flow/werkflow-planning#848, "No drift"). It measures each screen at 375 and 1280 px, light and dark. `audit:visual`, which every change that can move a screen selects, holds each converted screen to every rule. `audit:visual:acceptance:company` measures all screens and keeps their findings.

- **The screen table** (`lib/testing/drift/screen-table.ts`) gives each screen its page part and the mockup of the signed-off design it is held to: its own, or its pattern's. The lead approves every change to it. `lib/testing/spec-support/drift-screens.test.ts` fails on a screen without a row.
- **Grundlagen** (`lib/testing/drift/grundlagen.ts`, Tier 2): a registry part in a size the registry gives it, text on the type scale, only theme tokens painted (text at full strength), only icons Grundlagen shows, a status colour only in a pill, marker, calendar entry, message or button, no disc of its own, one filled action. The allowed sizes and icons come from the registry and the Grundlagen page (`tests/audit/support/drift/registry-render.tsx`), the steps and colours from the page's own tokens. `tests/ui-contracts/drift-measures.spec.ts` plants one fault per rule and proves each fails.
- **No page left behind** (Tier 2): a screen renders its page part as its root, or stands on `lib/testing/drift/unconverted-screens.json`. That list only shrinks; a screen leaves it in the PR that converts it, and from then on every rule holds. The company run keeps each screen's findings, held or not, under `.agent-logs/playwright-runs/<run>/drift/`: the work list of the screens still to convert.
- **The first converted screen** puts `tests/audit/visual/references.spec.ts` on the files that hold the KI organization (`lib/testing/selection/test-groups.ts`), because the company lives there. `lib/testing/selection/test-groups.test.ts` fails until it does.

A finding on a converted screen is a drift to repair, never a reason to change a rule. A part Grundlagen lacks goes into the registry in its own PR first.

### Keep accepted screens as visual references

`audit:visual` (`tests/audit/visual/references.spec.ts`) compares one screenshot per page family with its reference, desktop and phone, light and dark. `tests/audit/support/visual-families.ts` names the families. The browser runs in Playwright's pinned image, so every reference carries the suffix `-linux`. The spec holds the page's wall clock while its timers run, so a countdown keeps its first value. It replaces clock-derived and run-specific text with constant stand-ins, and a text reference (`.txt`) beside each image must match exactly, so a changed word fails even under the pixel tolerance. A verification run never writes a reference.

On an Apple Silicon Mac, that image is amd64, and its Chromium crashes on launch under Colima's default QEMU emulation; it needs Rosetta ([machine setup](machine-setup.md#set-up-a-new-machine)). `colima ssh -- ls /proc/sys/fs/binfmt_misc` lists `rosetta` when it is on. With Rosetta installed (`softwareupdate --install-rosetta`), an existing `vz` VM (`vmType: vz` in `~/.colima/default/colima.yaml`) takes `rosetta: true` in that file, a `colima restart` and `bunx supabase start`. A `qemu` VM cannot use Rosetta. The setup command never creates one. `colima delete` erases everything in its profile (containers, volumes and images), so back up what you need first, then run `colima delete`, the setup command, and on `main` `bunx supabase start` and `bun run stack:sync` ([machine setup](machine-setup.md#set-up-a-new-machine), step 5). Either path stops the shared stack and takes no stack lock: start only while no worktree holds the stack, and ask the other threads to start no run until the last command has finished.

A failed comparison is an intended design change that is not accepted yet, or a regression to repair. Never update a reference to make a run pass.

To update references after an intended design change:

1. Accept the rendered change through [rendered design acceptance](#rendered-design-acceptance).
2. Run `WERKFLOW_UPDATE_VISUAL_REFERENCES=1 bun run test:audit:focused --grep "@AUDIT-VISUAL rendered references"`. The full title matters: the bare tag also matches `@AUDIT-VISUAL-ACCEPT`, and the runner refuses two spec files. The run rewrites differing images and text references and writes missing ones. An image under the tolerance is rewritten when its text reference changed, or when you delete it first. The update run certifies nothing and may repeat. With a Boat key it runs on Boat at the tree's migrations, so a branch with a migration updates its references too, and the references of a passed run come back into the checkout with a list ([focused runs on Boat](boat-verification.md#focused-runs-on-boat)).
3. Look at every changed image. Keep the ones the accepted change explains and restore the others with `git checkout`. List the kept ones under "For the owner to look at".
4. Run `bun run test:verify --group audit:visual`. A failure there follows [Failures](testing.md#failures).

## Audit a wave

1. Run the release plan and the cloud canary on the wave's final tree.
2. For each virtue, read its block in `AGENTS.md` and its owner doc. Walk the wave's slice records against the Tier 3 defaults and the recorded divergences. Write one finding list per virtue with file and line. A divergence that recurs means its default should change.
3. Check registration. Every flow the wave added is a journey in `lib/testing/journeys.ts` or a measured scenario, a component contract, or a catalog clause with coverage. A declined registration states its reason in the slice record.
4. Push every finding up the ladder ([decision 0005](../decisions/0005-enforcement-ladder.md)). Build the mechanism where one is reachable; otherwise add a [backlog](enforcement-ladder-backlog.md) row. Change the rule in the same change when the finding shows it was missing or wrong.
5. Record the audit in the PR that closes the wave. Move every lasting fact to its living home.

A finding changes its owner doc and its check. It does not trigger another audit of the whole app.
