# Verify on Boat

On a workstation with a Boat key, `bun run test:verify`, each [focused browser run that needs it](#focused-runs-on-boat) and [a migration's types](#types-on-boat) run on a short-lived Boat machine instead of the workstation (owner decision 15, werk-flow/werkflow-planning#294). Type-aware lint, the build, the stack and the browsers then load Boat's machine, not the 16 GB PC that agents share. CI stays on GitHub's runners ([decision 0012](../decisions/0012-pull-requests-ci-and-releases.md#ci)).

## How a run picks Boat

`lib/testing/boat/verify-on-boat.ts` owns the choice. A run goes to Boat unless one of these holds; then it runs locally and prints why. Without a usable key, or when Boat fails, only the cheap groups run locally ([Fallback](#fallback)).

- CI, or the Boat machine itself.
- `WERKFLOW_VERIFY_LOCAL=1`.
- `--mode release`, or a group under `audit:performance` without `--untimed`: their medians measure the workstation's wall clock. Every other audit group runs on Boat. Lab counts repeat on any machine, and layout groups check computed boxes. Visual groups render in the pinned Playwright image on `linux/amd64` ([visual references](standards-audit.md#keep-accepted-screens-as-visual-references)), so a Boat machine compares with the same references as the workstation and CI. A new machine pulls the image once, in about 30 s.
- `--target cloud`: the canary needs DEV's secrets.
- The plan prints `[verify] refused:` (an unclassified failed run): the run ends there, exit 1, nothing run.
- The plan runs no group, or only cheap groups, at most one of them not a SQL group. A Boat run's upload and setup cost more than these groups do here (`CHEAP_HERE`, `verify-on-boat.ts`). `static:lint` goes to Boat even alone, as do `ui:contracts` and the browser groups. A SQL group goes to Boat while the shared stack [drifts](testing.md#recurring-traps).

Boat runs only the final verify before `gh pr ready`, on a committed tree (owner decision 2026-12-04, the $20 cap). A plan that would go to Boat while any path differs from `HEAD`, untracked files included, goes to no machine: Boat is [unavailable](#fallback), and the line names the count and one path (`uncommittedReason`, `verify-on-boat.ts`). Iterations run the cheap groups here, and CI runs the heavy ones on every push.

The whole plan runs there, static gates included. A Boat run takes no heavy slot, and holds the workspace lock while the machine runs, so the edit guard works as during a local run.

The machine starts from the saved snapshot `werkflow-verify` and runs `scripts/boat/remote-verify.sh`. It rebuilds the checkout at the same absolute path and in the same form (main checkout or linked worktree) from `HEAD`, the local commits and the working tree, untracked files included, with the evidence history of `.agent-logs/`. The machine checks out `HEAD` itself, so only the files that differ from it travel: a machine's file host may accept as little as 0.07 MB/s. Before the stack starts, `scripts/boat/check-tree.ts` checks that git reads the rebuilt checkout as changed since `HEAD` in exactly the paths it reads on the workstation, because a plan without a baseline report selects from those paths. A difference fails the setup and names the paths. It starts a fresh stack at this tree's migrations, serves the build when the plan runs a browser group, runs `bun run test:verify` with the same arguments, and returns every report, log, manifest and archive the run wrote, plus a browser run's traces and screenshots when its group did not pass (`lib/testing/boat/result-files.ts`). So selection, proofs, reports and [failure classification](testing.md#failures) work as for a local run.

A proof records its backend by a digest of `.env.local`, which on a workstation also holds credentials that never leave it. The machine compares its stack's values with the workstation's by digest, value by value, and only then records the workstation's digest (`scripts/boat/check-environment.ts`). So a Boat proof counts locally and a local proof on Boat. A difference fails the setup and names the keys.

`static:docs` cannot read the private werkflow-business clone on Boat and leaves its links unchecked, as CI does without its token.

### Tell which ran

- `[verify] Running on Boat machine bx_…` opens a Boat run. Its end names the machine time and cost.
- `[verify] Running locally: <reason>` opens a whole local run that belongs on the workstation.
- `[verify] BOAT IS UNAVAILABLE: <reason>` in a block after the plan: the heavy groups did not run ([Fallback](#fallback)). A plan without heavy groups prints one line `[verify] Boat is unavailable: <reason>` instead.

### Fallback

When Boat is unavailable, a run never sends its heavy groups to the workstation by default. A heavy local fallback once overloaded the shared PC for hours.

Boat is unavailable when one of these happens before the results are back:

- The workstation has no key, or a key it cannot use: expired, malformed or readable by others.
- Boat refuses: no ready machine, a start or member limit (at most 10 machines at once), an exhausted plan, or a rejected key, which says how to renew.
- The network to Boat fails.
- The run cannot be packed for Boat: an untracked dotfile or a file that looks like a credential, a file git reads as unchanged although it differs, or an `.env.local` that points elsewhere than the local stack.
- The machine fails its setup or runs out of memory.
- The [budget](#budget) is spent, or its spend cannot be read.
- The tree differs from `HEAD`: Boat runs only the final verify.

The run then plans locally and runs only what costs the workstation little: the SQL groups, `unit:all`, the static gates other than `static:lint`, and timed wall-clock groups. `static:lint`, `ui:contracts` and every other browser group are recorded `blocked` with the reason, as [blocked verification](testing.md#failures), not a product failure. A block after the plan names the reason, each held-back group with its usual local cost, and the command that runs them on the workstation deliberately: `WERKFLOW_VERIFY_LOCAL=1 bun run test:verify` with the same arguments. Such a run cannot pass: it exits 1, its report reads `failed`, and its last line starts `NOT A PASS`. The next run selects the blocked groups again. A test failure on Boat is a result, never unavailability. CI and the Boat machine never ask Boat and run their whole plan.

Before a machine exists, a connection that fails on the way to Boat (refused, reset, unreachable, a failed name lookup or a timeout) gets two fresh attempts over 30 s. They send the same idempotency key, so Boat starts one machine at most. Boat's own refusal gets none.

A file transfer retries on a fresh request before it counts as a failure, because the machine still holds the file (`lib/testing/boat/boat-transfer.ts`). Each upload gets one retry after a deadline of 30 s plus 1 s per 256 kB, so a stalled upload does not hold a billed machine for minutes. The results download gets three retries over about 40 s, so a dropped connection never throws away a finished run. The upload and the download each log their size and time.

A failed browser group's world is cleaned on its machine before the machine goes; when that fails, the run says so and names `bun run test:runs cleanup <run-key>` for the workstation. Diagnose the failure from the trace and screenshot that came back, and classify it as usual. Its one `environment` retry follows a [fresh-world replay](testing.md#failures).

## Budget

The owner capped Boat at the plan's included $20 of machine time a billing period (2026-12-04: "Cap at $20 a month"), so nothing is paid from the wallet. Before the cap, the fleet spent about $5 a day against a plan worth $0.65 a day.

- **Source.** The machine that holds werkflow-planning's `boat-starts` lease (`ops/boat-starts.py`, the netcup VM, or the PC while the VM is gone) reads Boat's `GET /limits` with its key every minute: the plan's included hours of a `default` machine, the hours left and the period's end. The spend is the used hours at Boat's price for an hour of `default`, $0.036. Boat's API names no period start; the period runs to `periodEnd`.
- **Publication.** Every 10 minutes the holder writes `budget` into the lease's state: `spent`, `cap` ($20), `stop_at` ($19), `period_end` and `read_at`, plus `error` when the last read failed. `spent_days` keeps each UTC day's last spend for 14 days. Read it in werkflow-planning with `git fetch origin '+refs/leases/*:refs/leases/*' && git show refs/leases/boat-starts:lease.json`.
- **Gate.** A run reads that state without a key (`lib/testing/boat/boat-budget.ts`), at most once a minute, before it reuses a machine (`acquireMachine`) and before every start (`boatClient`'s `create`, the one call that starts a machine). From $19, Boat starts and reuses nothing until the period ends; the dollar left covers runs already going. A spend older than 20 minutes, a failed read or a lease it cannot fetch counts as over the budget. Boat is then [unavailable](#fallback), and the reason is one line with the spend, the budget and the period's end. `boat-api.test.ts` runs every client method over the budget and fails on one that starts a machine, and on any other file that names Boat's API.
- **Alarm.** At 80% the holder opens `Ops alert: Boat budget` for the owner once a period, and closes it when the next period starts. A thread owns it through ci-alert and finds what spends the budget. When no machine has read the budget for 45 minutes, `Ops alert: Boat start counter` opens with the last read's failure.
- **Measure.** The daily spend is the difference between two days' `spent_days` in one period. Before the cap, the checkouts' `.agent-logs/boat-runs.jsonl` on netcup recorded $5.01 on 2026-12-03 (237 starts, 129 machines recorded) and $4.70 on 2026-12-04 (137 starts, 123 recorded). Those records miss each machine's idle time after its last run.

## Machine reuse

Boat counts every create, fork and resume as a start; the plan includes 200 a day, and the wallet pays for more. So a checkout's consecutive runs share one machine (`lib/testing/boat/machine-reuse.ts`):

- **Wipe.** After a run with an exit code, `scripts/boat/wipe-machine.sh` kills every earlier command's cgroup, then removes the stack's containers, volumes and network, the checkout and its clones, and every upload, result, log, temporary file and Boat command log. Before its first run, a fresh machine lists every path in the home folder, `/tmp`, `/var/tmp` and `/dev/shm`, copies `~/.supabase` and Next.js's `~/.config/nextjs-nodejs`, and marks the time. The wipe removes what the run added at the top of the home folder, every path added and file changed since the mark in the temporary folders, and restores both as recorded. It then checks that no path was added and no file changed since the mark in any of those places, outside the Bun package cache, Boat's machine agent, the seed clone and the desktop session's state, and that no container or volume remains. Only the X server's lock and socket folders and root's systemd folders at the top of `/tmp` are left alone. A check that fails or cannot complete deletes the machine.
- **Main's script.** Every wipe and record runs `origin/main`'s copy, fetched first, whatever the branch, so it follows the snapshot and Boat's agent (`main-wipe-script.ts`). An unreadable copy refuses the start or deletes the machine.
- **Agent folders and keyring.** Boat's machine agent writes a `boat` skill and a mode-600 config into each coding-agent CLI's folder (`~/.claude.json`, `~/.codex`, `~/.pi`, `~/.config/opencode` and others), and the desktop session creates an empty keyring (`~/.local/share/keyrings`). No agent file has a CLI's login-file name, and no run starts an agent or uses the keyring. `record` and every wipe remove them and check they are gone.
- **Idle deadline.** The wiped machine waits 5 minutes for the checkout's next run, which finds it by a record in `~/.cache/werkflow-boat/idle-machines/` and the machine's `checkout` label, a digest of host and path. A detached reaper deletes it once that window passes; as a reaper can die, every run first deletes this workstation's machines whose window passed. Taking a record is a rename, so a run and the reaper never both get it, and the workspace lock keeps two runs of a checkout apart. The next run starts a fresh stack.
- **Lifetime.** Boat stops and erases a run machine 3 hours after its creation, and the key may not move that deadline. So a machine takes a run only with an hour of life left.
- **Deletion.** A run deletes its machine after a Ctrl-C, a command without an exit code, an out-of-memory kill, a failed wipe or under an hour of life left; a failed setup keeps it. A Boat refusal while a run looks for its kept machine makes Boat unavailable, and the run deletes the kept machines whose records it took. Each run deletes its checkout's other machines, such as a killed run's.

A run that keeps its machine ends `… wiped and kept 5 min for this checkout's next run`; the next opens `… kept from this checkout's last run.` One that deletes it ends `… deleted: <reason>`.

Of 597 follow-up runs from 2026-11-28 to 2026-12-04, 53% started within 5 minutes of the last one's end and 80% within 15. A minute of an idle `large` machine costs $0.0012. Over those runs, a 5-minute window cost about $3.40 of machine time where 15 minutes cost $6.15, for 160 more starts. A shorter window costs less while starts stay under the plan's 200 a day.

Idle machines count toward the 10 machines a member may run at once, which all workstations share, and toward the plan's limit. When Boat refuses a start at either limit (`429 member_limit_reached` or `limit_reached`), the run deletes this workstation's idle machines, oldest first, through the reaper's rename. Without one, it deletes one machine that another workstation, by its `workstation` label, kept idle for over 3 minutes (`lib/testing/boat/machine-eviction.ts`). A passed wipe leaves `/var/lib/werkflow-pristine/idle` on the machine; the owner's next run and an evicting run each rename it, and only one rename succeeds, so a machine a run uses is never deleted. The run then tries once more. Only a second refusal, or one with nothing to delete, makes Boat unavailable. `503 out_of_capacity` and `no_ready_machine` are Boat's own shortage and delete nothing.

## Focused runs on Boat

A focused run (`test:audit:focused`, `test:golden:focused`) needs a production build, its server, the stack and a browser, and the server refuses a stack whose migrations differ from the tree's. It goes to Boat (`lib/testing/boat/focused-on-boat.ts`): a rendered acceptance capture (`--grep "@ACCEPT <set>"`) and a [visual reference update](standards-audit.md#keep-accepted-screens-as-visual-references) always, any other focused run or `--fresh-for` replay when the tree's migrations drift from the shared stack's. The machine serves a build at the tree's migrations and runs the same command; the run folder comes back, captures under `.agent-logs/playwright-runs/<run>/acceptance/<set>/`. An iteration takes about 2 minutes on a kept machine, 3 on a new one. Start no test server for it.

Only a passed update run places what it rewrote or wrote, listed; a failed run's stay in the evidence. Any file but a `.png` or `.txt` directly in an audit snapshot folder, an absolute or `..` path, or a link refuses the whole set (`lib/testing/boat/reference-updates.ts`). A reference changed here meanwhile stays; each replaced one is kept in `.agent-logs/visual-reference-replaced/`.

Both sides render in the pinned Playwright image: a Boat and a local capture of one commit differed only in the run id and by 1 of 255 in at most 99 pixels an image. A Boat capture costs the workstation 19 s of processor time, a local one 500 s at up to 3 GB.

A focused run stays local under `WERKFLOW_VERIFY_LOCAL=1`, with `--reuse-run` (the retained world lives on the workstation's stack) or with `--target cloud`; a capture or update prints why. A `--reuse-run` replay stays local.

When Boat is [unavailable](#fallback), nothing runs: a block names the reason, writes nothing and exits 1. To run here on purpose, start `bun run test:server local` in a second shell, then the same command with `WERKFLOW_VERIFY_LOCAL=1`.

## Types on Boat

`bun run types:generate -- --local` reads the stack on its machine where that stack has the tree's schema: CI, a Boat machine, a shared stack whose ledger matches. Otherwise a Boat machine's fresh stack generates the file, byte for byte what CI's check computes. Without Boat, CI's SQL job uploads it (`database-types`) when the committed types are stale, which the command takes.

## The key contract

| Setting | Value |
| --- | --- |
| Name | `werkflow-pc` on the PC (WSL user), `werkflow-mac` on the Mac, `werkflow-vm` on the headless Linux host |
| Organization | `WerkFlow`; it bills the plan's included $20 a month. Runs stop at [the budget](#budget), so the wallet pays for nothing; auto top-up stays off. |
| Expiry | 90 days |
| Actions | Custom: exactly `sandbox.create`, `sandbox.read`, `sandbox.stop`, `sandbox.resume`, `sandbox.fork`, `sandbox.delete-own`, `exec`, `file.read`, `file.write`, `snapshot.read`, `snapshot.write`. The netcup VM's and the PC's keys add `account.read`, which [the budget](#budget)'s `GET /limits` needs. No environment or sandbox restriction. |
| File | `~/.config/werkflow/boat-api-key`, mode 600, folder mode 700, one line holding the key |
| Expiry file | `~/.config/werkflow/boat-api-key.expires`, one ISO date |

The runner reads the key in its own process for Boat's REST API. It never writes the key elsewhere and needs no Boat CLI and no SSH. A run refuses a key file or folder others can read, and counts Boat as unavailable when an untracked file is a dotfile or looks like a credential.

Agents never read the key or the Boat CLI's config, which holds a key in plain text after `boat login`. `.claude/hooks/refuse-boat-key-reads.ts` refuses such a call in Claude Code and Codex, and `permissions.deny` in `.claude/settings.json` covers Claude's file tools. The expiry file stays readable.

Machines get code and the local stack's synthetic data only: no customer data, no PROD or DEV secret, no Claude, Codex or GitHub credential. Each machine is created with `noEnv`, the organization's environment `base` is "Safe for third parties", and the snapshot holds no agent CLI folder. A run machine is created with snapshots and monitoring off: a stop erases it, and Boat keeps none of its command output, process list or memory samples once the run has read them.

## Set up a workstation

On the PC inside WSL Ubuntu, on the Mac in Terminal:

1. The owner creates the key under [the key contract](#the-key-contract) in the Boat dashboard and copies it once.
2. Install it without echo. Paste the key, then press Enter:

   ```sh
   sh -c 'umask 077; mkdir -p ~/.config/werkflow; chmod 700 ~/.config/werkflow; stty -echo; IFS= read -r k; stty echo; printf "%s\n" "$k" > ~/.config/werkflow/boat-api-key'
   ```

3. Record the expiry date the dashboard shows: `echo <YYYY-MM-DD> > ~/.config/werkflow/boat-api-key.expires`.
4. Codex: trust the project hooks once with `/hooks`. Claude Code reads its rules from the repository.
5. Check: `bun run test:verify --group static:lint` prints `Running on Boat machine`. A single SQL group runs locally unless the stack drifts.

Never export the key from a shell profile, and never run `boat login` on a workstation. For manual inspection, `bash scripts/boat/install-cli.sh` installs the pinned CLI with a checksum check.

## Rebuild the snapshot

Run `bun run boat:snapshot` after a change to the Bun version, the Playwright version, the Supabase CLI version or `supabase/config.toml`. It prepares a machine with `scripts/boat/prepare-snapshot.sh` at `origin/main` and saves it under the same name; a failed save keeps the last good snapshot. The snapshot holds the stack's images as a file and no stack container: Boat pulls a registry image again at every start, and recreates a snapshot's containers late, which would race the run's own stack. A stale snapshot still works: the run installs and pulls what changed, only slower.

## Renew the key

The key lasts 90 days and cannot be extended. From 14 days before its expiry, every run prints a reminder, and the ci-alert pass in werkflow-planning `ops/` opens `Owner action: Boat key` for the owner, weekly until the new date is written. Create the new key, install it with step 2, write its expiry date, then revoke the old key in the dashboard.

## Residual exposure

The owner accepts these residual exposures.

- Agents run as the owner's OS user. The guard stops accidental and habitual reads, not a deliberate one.
- The key reaches every machine of the organization, but deletes only its own.
- `account.read` on the netcup VM's and the PC's keys also reads the account, its limits and wallet balance, and lists its API keys without their secrets.
- The snapshot build keeps monitoring on, so Boat keeps its output for 90 days. It prints no secret.
- A machine kept between runs holds no checkout, result, log or stack data, but the package and image caches its runs filled: npm packages Bun installed and the stack images, all public. It holds them until a reaper deletes it, or at most 3 hours after its creation. A run whose workstation process dies leaves its data on the machine for at most as long, as before reuse.
- A run that overwrote a file the snapshot holds in the home folder and set its modification time back before the wipe's mark would pass the check; no step of a run does either. An exact check needs a baseline of change times taken after Boat has copied the snapshot in, which adds about 100 s to every run on a new machine.
- During a run, the coding-agent config files Boat's machine agent writes may be on the machine. Their contents were not read: they may name Boat's per-machine token, which with `noEnv` reaches only that machine's own ports.
