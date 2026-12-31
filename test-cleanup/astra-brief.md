# Brief for an Astra round on a test clean-up PR (werk-flow/werkflow-planning#1565)

Review only. Do not edit files you leave behind, commit, push, comment on GitHub, or start subagents. Planted faults run in memory or are reverted at once.

**Repo:** your own worktree of werk-flow/werkflow-app, at the head your task names. **Diff:** `git diff $(git merge-base origin/main HEAD)..HEAD`. **PR body:** `gh pr view <n> -R werk-flow/werkflow-app --json body -q .body`; it lists every case that goes or gets shorter, why, and what still covers it.

**Intent:** delete or shorten the cases that do not stop a real fault, by the rule "Decide whether a test stays" (`git show origin/main:docs/technical/testing.md`). The owner decided the clean-up. Each case was judged by two readers, a disagreement by a third. Out of scope: whether the clean-up should happen, cases that stay, other test areas. Every case in a protected area (money, documents, working hours, access, security, privacy, secrets, migrations, data integrity, what CI runs and lets merge) stands exactly as on the base. An entry marked "nothing, accepted" is an accepted gap: do not repeat it without a new, concrete reason.

Look above all for:

1. A deleted or shortened case that stopped a real fault no remaining test catches. A real fault: a person loses input or focus, sends twice, reads a wrong amount, time or state, acts on an outdated value, cannot reach a control or finish their task; or a scanner, guard, runner or audit lets wrong code or a wrong green result through. Name the exact mutation that would now pass.
2. A named cover that is missing, itself deleted, or skips the exact branch the deleted case ran. Open each one. Reviews of the sister PRs found this most often.
3. A non-test change that alters behavior.
4. A shortened case that no longer proves its title, or a PR body entry that does not match the branch.
5. Leftovers: a helper, fixture, import, parameter or export only deleted tests used.

Read AGENTS.md first. Judge against it, docs/technical/testing.md and docs/technical/code-quality.md.

- Report every such case you find now, not one per round. A small, loud or unlikely fault is accepted by the rule: do not report it.
- blocker = the intended case is wrong or a hard rule breaks. should = a real bug callers will hit. nit = the rest.
- Name the concrete input or state and the wrong outcome. Without a concrete failing case, report no finding, except for the security exception below.
- A blocker or should counts only with a command and its output, or a failing test, that demonstrates the failure. Otherwise downgrade it to nit. For a component contract, one spec at a time with `bun run test:ui <spec-name> -g "<title>"` is a proof where your task allows it; where it does not, quote the mutated line and every remaining assertion that runs it.
- If a security failure cannot be demonstrated quickly, keep its severity with `unproven: <reason>` and investigate it.

**Machine:** other agents use it. Reading and unit tests only: no build, no full type check, no captures, no Boat run. Convention and selection tests need `bun test --timeout 60000`. Do not start, stop or reset the local Supabase stack. Never open a key file or `~/.config/werkflow`.

Reply:

```
VERDICT: APPROVE or CHANGES
<each ledger item of your task>: resolved or still open
S<n> [blocker|should|nit] <file>:<line> <input or state> -> <wrong outcome>. Fix: <suggestion>
Proof: <command and output, or failing test and failure output; for unproven security: unproven: reason>
```
