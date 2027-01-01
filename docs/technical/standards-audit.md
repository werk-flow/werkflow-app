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

**Scorers.** The two members of the [`council` skill](../../.claude/skills/council/SKILL.md#1-set-up-the-climb-before-the-first-change), each a fresh instance at high effort that works read-only, with the sheet, the captures and the reference set and nothing from the build thread. The GPT member scores first; the Claude member scores once the GPT member passes, and both must pass on the same commit. Where they differ by 4 or more on a criterion, a third scorer scores it and the median counts.

**References in the panel.** Two reference products are scored in the same round on the same criteria; a round without them does not count. They set the bar, never the look. The set lives in `werkflow-planning`, and no image of it enters this repository.

**Color.** Every scorer's brief says it: a gray, colorless result is a failure, and it scores 4 or less on Color & contrast.

**Task flow.** The lab test of each daily journey (`lib/testing/journeys.ts`) counts its clicks from the start screen it opens to the usable result (`lib/testing/journey-clicks.ts`): each pointer press, each browser back, and each text field the user must click into before typing. Typing and keys count nothing, and the navigation to the start screen stays out. `lib/testing/journey-clicks.json` holds the references, a [shrink-only list](testing.md#grow-a-shrink-only-list): a count above its reference fails, and a count below it fails until the pull request lowers the entry. A new journey joins with its first count. Whichever journeys of a role measure a catalog flow, its lowest count never rises (`lib/testing/journey-successors.ts`). The same probe fails a dead end, a screen whose only way forward is back. It reads the topmost open dialog, else `main`, on the usable result and whenever the user leaves by a back control or the browser's back. It does not judge a screen that still shows a loading skeleton. A back control is a breadcrumb link, a dialog's close control, or a control named „Zurück“, „Schließen“ or „Abbrechen“.

**Pass.** Provisional: a mean of 8 or more from each scorer, with no criterion under 6. After the first three council rounds the owner decides between this and every criterion at 8 or more. Scores go into the wave's record in `werkflow-planning`, one row per criterion, with a line of reason for each score under 8.

### Captures

The skeleton sweeps give a record page's record a name of ordinary length, the median of the made-up company's names of its type (`layoutNames` in `tests/audit/support/layout-fixtures.ts`), and the billing review's job an ordinary number (`giveOrdinaryJobNumber` in `skeleton-geometry.ts` beside it). The office's job and project pages get the rows ordinary ones have (`ordinary-job.ts`, `ordinary-project.ts`), the handover routes finished work (`ordinary-handover.ts`); every other layout audit keeps the long world names, which prove that a title wraps at 375 px. The sweep's maintenance contract covers one site (`maintenance-contract-fixture.ts` there): the page's URL names only the number, so its skeleton keeps the place of the call, the directions, the address and the contact that only such a contract has. The recorder also measures the app shell: each `data-shell-region` (the desktop rail and the phone's tab bar), its children and its links, so a late or moving rail item breaks the frame. The static shell (`components/sidebar/app-shell-skeleton.tsx`) knows no role, so `tests/ui-contracts/sidebar.spec.ts` holds only its regions to the admin's and field worker's shell. Recollect the skeleton baseline after recorder or ordering changes. `bun run test:runs compare-skeletons <left-run-key> <right-run-key>` compares retained geometry key sets, including passing runs. Report changed keys before pushing. `lib/testing/skeleton-geometry/excluded-routes.json` excludes whole routes for every role and tab, with a trailing `/**` every route below too, and can only shrink. Zeiterfassung and its subpages wait for their Phase 3 composition fix: the shared layout's read suspends without a page skeleton, optional server fallbacks differ from client loading frames, and late-mount reads make measurement order unstable. Excluded cases remain inventoried. An area whose every case is excluded runs no round; `lib/testing/spec-support/skeleton-geometry-cases.test.ts` asks for its rounds back once one is measured.

- Add a set as one file, `tests/audit/support/acceptance-sets/<set>.ts`, named after its id: it calls `acceptanceSet` once, cites the `werk-flow/werkflow-planning` issue it serves, if any, and holds the records it seeds. Delete the file when its review ends, unless its comment keeps it: once every issue and owner review that cites it has closed, or, when its PR is its only review record, once that PR closes. The images stay in their run directory and the planning copy. `lib/testing/spec-support/acceptance-groups.test.ts` caps the open sets, because one browser job runs them all. Run `bun run test:audit:focused --grep "@ACCEPT <set>"`. The fixture writes an image only of a ready screen. On an app page that includes the live reads that land after the page body without a skeleton, such as the nav's badge counts (`settleLiveShell`); a visual reference waits the same way.
- To judge a screen with real-looking data, open it in the made-up company: `bun run test:audit:focused --grep "@ACCEPT shk-betrieb <screen>"` seeds one SHK company on an ordinary working day, proves that the screen shows its data and writes its images. `tests/audit/support/company/screens.ts` names every screen, its role, the data it must show and the regions that stay empty. Add a screen there, its data in the area files beside it. `lib/testing/spec-support/company-screens.test.ts` fails when an inventoried route has neither a screen for its role nor a reason in `SCREENS_WITHOUT_DATA`. Run locally with `KEEP_WORLD=1` to keep the company and open any other page by hand: sign in with the run's KI accounts (`kiOrganizationFor` in `tests/golden/support/db/ki.ts`), then delete it with `bun run test:runs cleanup <run-key>`.
- With a Boat key the capture runs on a Boat machine and brings its images back to the same folder; start no test server for it. To capture on the workstation on purpose, run `bun run test:server local`, then the capture with `WERKFLOW_VERIFY_LOCAL=1` ([focused runs on Boat](boat-verification.md#focused-runs-on-boat)).
- The inventory rounds (`tests/audit/support/acceptance-rounds.ts`) run as one group per dialog opener module, plus `pages` and `standalone`: `bun run test:verify --group audit:visual:acceptance:customers`. A focused run takes one spec file, so `--grep` a round with a capture id.
- A capture id ending in `-loading` or `-error` captures that state.
- Skeleton sweeps run in light mode; `lib/ui/design-tokens.test.ts` refuses theme-dependent geometry.
- Capture a changed screen before and after the change, so the reviewer judges a pair.
- Images land under `.agent-logs/playwright-runs/<run>/acceptance/<set>/`. Only a capture whose entry in `acceptance/index.json` says `passed` is evidence. Cite it as `` `capture:<run-key>/<set>/<capture>-<width>-<scheme>` ``.
- Upload PR images to `pr-screenshots-<digit>` using the PR number’s last digit ([file a PR](../../.claude/skills/file-pr/SKILL.md)), never into a branch.
- `.github/workflows/pr-screenshots.yml` deletes a PR's images when it closes. Commit a capture for the owner to look at to `werk-flow/werkflow-planning`, which is private, and link that copy. Make the small clone from its `AGENTS.md` for that. A full clone takes 6 GB.

### Hold each screen to Grundlagen and its pattern

The [drift guard](drift-guard.md) holds every company screen to the Grundlagen sheet and its picked page part.

### Keep accepted screens as visual references

`audit:visual` (`tests/audit/visual/references.spec.ts`) compares one screenshot per page family with its reference, desktop and phone, light and dark. `tests/audit/support/visual-families.ts` names the families. The browser runs in Playwright's pinned image, so every reference carries the suffix `-linux`. The spec holds the page's wall clock while its timers run, so a countdown keeps its first value. It replaces clock-derived and run-specific text with constant stand-ins, and a text reference (`.txt`) beside each image must match exactly, so a changed word fails even under the pixel tolerance. The image may differ in 0.2 % of its pixels, but no 32 × 32 window, at a 16 px step, in more than 16 (`lib/testing/visual-local-change.ts`), so a restyled tab fails while scattered anti-aliasing passes. A verification run never writes a reference.

An app page's reference shows the page alone. The app shell has its own few (`SHELL_REFERENCES`), so a shell change redraws no page. `tests/audit/support/shell-regions.ts` separates them. Every family first checks the shell against its reference and its edge with the page.

On an Apple Silicon Mac, that image is amd64, and its Chromium crashes on launch under Colima's default QEMU emulation; use Rosetta ([machine setup](machine-setup.md#set-up-a-new-machine)). `colima ssh -- ls /proc/sys/fs/binfmt_misc` lists `rosetta` when it is on. An existing `vz` VM takes `rosetta: true` in `~/.colima/default/colima.yaml`, a `colima restart` and `bunx supabase start`. A `qemu` VM must be replaced: `colima delete` erases its containers, volumes and images, so back up first, then run the setup command, and on `main` `bunx supabase start` and `bun run stack:sync`. Both stop the shared stack without its lock: start only while no worktree holds the stack, and tell the other threads.

A failed comparison is an intended design change that is not accepted yet, or a regression to repair. Never update a reference to make a run pass.

To update references after an intended design change:

1. Accept the rendered change through [rendered design acceptance](#rendered-design-acceptance).
2. Run `WERKFLOW_UPDATE_VISUAL_REFERENCES=1 bun run test:audit:focused --grep "@AUDIT-VISUAL rendered references"`. Use the full title: the bare tag also matches `@AUDIT-VISUAL-ACCEPT`. The run rewrites differing images and text references and writes missing ones. An image under the tolerance is rewritten when its text reference changed, it breaks the window cap, or you delete it first. The update run certifies nothing and may repeat. With a Boat key it runs on Boat at the tree's migrations, and a passed run's references come back into the checkout with a list ([focused runs on Boat](boat-verification.md#focused-runs-on-boat)).
3. Look at every changed image. Keep the ones the accepted change explains and restore the others with `git checkout`. List the kept ones under "For the owner to look at".
4. Run `bun run test:verify --group audit:visual`. A failure there follows [Failures](testing.md#failures).

After you merge `origin/main`, run `bun scripts/redraw-references.ts` with only reference conflicts open. It writes what main explains and names the commits in `.agent-logs/visual-redraw/<run>/report.md`. Exit 2: copy each of this branch's differing references you accept from `rendered/`. Exit 1: an unexplained difference or a failed run; nothing was written.

## Audit a wave

1. Run the release plan and the cloud canary on the wave's final tree.
2. For each virtue, read its block in `AGENTS.md` and its owner doc. Walk the wave's slice records against the Tier 3 defaults and the recorded divergences. Write one finding list per virtue with file and line. A divergence that recurs means its default should change.
3. Check registration. Every flow the wave added is a journey in `lib/testing/journeys.ts` or a measured scenario, a component contract, or a catalog clause with coverage. A declined registration states its reason in the slice record.
4. Push every finding up the ladder ([decision 0005](../decisions/0005-enforcement-ladder.md)). Build the mechanism where one is reachable; otherwise add a [backlog](enforcement-ladder-backlog.md) row. Change the rule in the same change when the finding shows it was missing or wrong.
5. Record the audit in the PR that closes the wave. Move every lasting fact to its living home.

A finding changes its owner doc and its check. It does not trigger another audit of the whole app.
