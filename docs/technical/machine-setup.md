# Set up a machine

How to ready a machine for agent work, which background jobs each machine runs, and who removes a finished worktree. [Environments](environments.md) owns the backends, the env files and how to work in a worktree.

## Set up a new machine

1. Install Bun, Node 22.18 or later, git, the GitHub CLI and Docker. Every machine runs one Node major; `node -p process.features.typescript` must print `strip`. Install no global Supabase CLI: `bunx supabase` runs the repository's pinned CLI. On Windows, clone and work inside WSL Ubuntu. On Linux, add the working user to the `docker` group (`sudo usermod -aG docker "$USER"`, then sign in again), so agents run Docker without `sudo`.
   In every Claude Code user settings file, deny the claude.ai Supabase connector with `"deniedMcpServers": [{ "serverName": "claude.ai Supabase" }]`. On the PC that means both `~/.claude/settings.json` in WSL and `%USERPROFILE%\.claude\settings.json` on Windows. The repository's MCP hook refuses the connector only in sessions that run its hooks; the setting covers the rest, such as the desktop app.
   On an Apple Silicon Mac, run `softwareupdate --install-rosetta` and `brew install colima docker flock`, then `colima start --cpu 4 --memory 6 --disk 40 --vm-type vz --vz-rosetta --mount-type virtiofs` ([why Rosetta](standards-audit.md#keep-accepted-screens-as-visual-references)). Grow the VM only for a measured need. On AC power, `caffeinate -s` keeps the Mac awake for agents.
   `ops/install-mac.py` keeps both running. Restart them only with `launchctl kickstart -k gui/$(id -u)/app.werk-flow.colima`; an app that starts them stays "running in background". Codex needs `codex features disable daemon_auto_start`.
2. Install the machine's [agent keys](#agent-keys). The machine's thread opens one T3 secret card with a field per key, delivered as files, and the owner creates each key for this machine and pastes it in. The thread runs `bun run agent-keys:install -- <NAME>=<file> …` with the card's files: it writes the keys into the key file and refuses one out of its shape.
   The DEV scripts (`migrations:check`, `auth:check`, `advisors:check`, `types:check` and the canary's DEV queries) send `SUPABASE_ACCESS_TOKEN` when the environment sets it, as CI does, and otherwise the key file's `SUPABASE_DEV_ACCESS_TOKEN` (`lib/security/dev-management-api.ts`). `types:check` hands it to the Supabase CLI in the CLI's environment. PROD is read only by the [PROD inspection](environments.md#which-tool-reaches-what). Never sign the CLI in with `supabase login` and its browser, which mints a token for the whole account, PROD included, and never with an account token. Never put an account token or a PROD key on an agent machine outside step 3's one exception, and never commit or print a token: `agent-access:check` fails on a Supabase token that does not reach DEV or that reaches PROD.
3. Get the DEV `.env.local` from the owner's password manager and copy it to `.env.dev-backup`, mode 600. `.env.live-backup` holds PROD keys and stays in the owner's password manager outside their [production session](environments.md#work-on-production).
4. The DEV MCP server `supabase` ([which tool reaches what](environments.md#which-tool-reaches-what)) is checked in: `.mcp.json` (approved in `.claude/settings.json`) and `.codex/config.toml`. A session starts `scripts/mcp/supabase-dev.ts` of its own checkout, root or worktree; other projects get no server. The script starts Supabase's MCP server, pinned in `package.json`, on DEV in read-only mode with the key file's `SUPABASE_DEV_ACCESS_TOKEN`. No token sits in a configuration file or an agent's environment, and nobody signs in. It refuses any ref but DEV's; the MCP hook reads the ref from the configuration.
   - Register no `supabase` server in user scope: `claude mcp remove --scope user supabase`, and delete `[mcp_servers.supabase]` from `~/.codex/config.toml`.
   - Run `bun install --frozen-lockfile` in the root checkout.
   - Trust the root checkout in Codex; its worktrees inherit the trust. Start Codex at a checkout's root: the script path is relative.

   Verify in each tool, in a worktree: `list_tables` and `select 1` answer, and a write fails with SQLSTATE 25006. Outside this repository, no `supabase` server starts. Never add a server for PROD. Install no Vercel CLI: a signed-in CLI acts for the whole account, PROD included. After a change to `.codex/hooks.json`, the owner trusts it with `/hooks` in Codex on each machine; Codex skips an untrusted hook.
5. On `main`, run `bunx supabase start` and `bun run stack:sync`. Create `.env.local-stack-backup` from `supabase status`, then run `bun run env:local`.
6. Run `bunx playwright install --with-deps chromium` once.
7. CodeRabbit: `curl -fsSL https://cli.coderabbit.ai/install.sh | sh`. The owner signs in once with `coderabbit auth login`. `bun run review:doctor` confirms both. Agents install CodeRabbit only here.
8. Install the [background jobs](#background-jobs); `bun run room` prints numbers.
9. Verify: `bun run agent-access:check` passes, `bun run migrations:check` passes, `bun run prod:inspect` fails and names the PROD inspection job, `bun scripts/check-r2.ts` passes, and `WERKFLOW_VERIFY_LOCAL=1 bun run test:verify --group golden:gg-00` passes beside `bun run test:server local`.
10. Store the "Setup worktree" action of `t3.json` in this machine's T3 Code settings: T3 Code runs it neither from `t3.json` nor from the project API's `scripts`. On a headless host, put it in `projectScriptOverrides` and in `projectSettingsOverrides.<project>.defaultProjectScripts` of `~/.t3/userdata/settings.json`, then run `t3 service restart`. Verify: a thread launched there gets `.t3/setup-done` and `.env.local` in its worktree.

### A headless Linux host

- Run T3 Code as the working user, never as root, and run `loginctl enable-linger` for that user, so its services outlive the login.
- T3 Code runs as a systemd user service with the `PATH` `/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin`. Link `bun`, `bunx`, `codex`, `claude` and `t3` into `/usr/local/bin`. Put the `PATH` export at the top of `~/.bashrc` too: Debian's returns early for a non-interactive shell.
- Docker publishes the local stack on `0.0.0.0`. On a machine with a public address, a firewall outside Docker drops every incoming connection except SSH and the UDP replies from ports 53, 123 and 7844. Without the 7844 rule, T3 Connect falls back to HTTP/2 after three minutes.
- Docker's published ports skip the host's `INPUT` chain, so the same machine also drops new connections from its public interface to every container. Add the rule to the `DOCKER-USER` chain for IPv4 and IPv6, and keep it across reboots and Docker restarts with a oneshot system unit that runs after `docker.service` and is part of it:

  ```sh
  for tool in iptables ip6tables; do
    "$tool" -C DOCKER-USER -i <public interface> -m conntrack --ctstate NEW -j DROP 2>/dev/null ||
      "$tool" -I DOCKER-USER -i <public interface> -m conntrack --ctstate NEW -j DROP
  done
  ```

  Verify after a reboot: `sudo iptables -S DOCKER-USER` and `sudo ip6tables -S DOCKER-USER` each list the rule, `curl -s http://127.0.0.1:54321` still answers on the machine, and a connection to port 54321 from outside fails.

## Agent keys

Agents hold four keys per machine (`pc`, `mac`, `netcup`) for DEV, staging and the Stripe sandbox, never for PROD or live Stripe, plus one shared Browserbase key. Revoking one machine's key leaves the others working. The keys live in `~/.config/werkflow/staging-agents.env` (on Windows in the WSL home), mode 600 in a 700 folder. `lib/security/staging-agent-keys.ts` owns the names and shapes, and reads the file for the process that uses a key, which never prints it. The owner creates every key ([step 2](#set-up-a-new-machine)); no agent creates, prints or forwards one.

| Variable | Key name | Scope | Used by | Expires | Rotate or revoke |
| --- | --- | --- | --- | --- | --- |
| `SUPABASE_DEV_ACCESS_TOKEN` | `werkflow-DEV-agents-pc`, `werkflow-DEV-agents-mac`, `werkflow-DEV-agents-netcup` | Scoped token: project WerkFlow App Dev only, Read on every area except secrets and API keys, no Write | The DEV MCP server ([step 4](#set-up-a-new-machine)) and the DEV scripts ([step 2](#set-up-a-new-machine)) | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Create a successor with the same scope in Supabase Access Tokens. Install it through the machine's secret card and run `agent-access:check`, then revoke the old token. Update its `credential-expiry.tsv` date. |
| `SUPABASE_DEV_SECRET_KEY` | `werkflow_dev_agents_<machine>` | A secret API key of DEV | Staging journeys: DEV test users and their rows | Never | DEV, Project Settings, API Keys: the key's row, Delete |
| `STRIPE_SANDBOX_KEY` | `werkflow-STAGING-agents-<machine>` | Sandbox restricted key (`rk_test_`). Write: Customers, Payment Methods, Setup Intents, Subscriptions, Invoices, Credit Notes, Refunds, Test Clocks. Read: Checkout Sessions, Payment Intents, Charges, Prices, Products, Events, Webhook Endpoints, Balance. Nothing else | Staging journeys in the sandbox | Never | The sandbox's API keys: the key's row, Delete |
| `VERCEL_STAGING_BYPASS_SECRET` | `werkflow-STAGING-agents-<machine>` | An extra Protection Bypass for Automation secret with this note, never the project's `VERCEL_AUTOMATION_BYPASS_SECRET` | The journeys' browser past staging's Vercel Authentication. Vercel accepts it on PROD's deployments too ([residual exposure](security.md#known-residual-exposure)); PROD's data still needs a PROD sign-in | Never | Deployment Protection, Protection Bypass for Automation: the secret's row, Revoke |
| `BROWSERBASE_API_KEY` | One key for all machines | Free plan, no card | [Research](../../.claude/skills/browserbase-research/SKILL.md) | Never | Settings: regenerate |

- `bun run agent-access:check` proves the file's modes and the keys' shapes, that the access token reaches DEV's project and is refused PROD's and a write, that the secret key reads DEV's Auth, that the Stripe key answers `livemode: false`, that staging refuses a request without the bypass and passes one with it, and that Browserbase accepts its key. PROD's ref comes from [the cloud-backend table](environments.md#the-two-cloud-backends); `writeRefusedOutcome` says when a write counts as refused. The reach probe runs on any `SUPABASE_ACCESS_TOKEN` assignment in the checkout's env files, so an account-wide token fails. It also fails on a PROD key file or link in a worktree (`bun run prod-key:unlink` removes links unread), and on an unreadable env file or one not in mode 600. It prints names and `ok`, `failed` or `missing`, never a value.
- The free plan allows one Browserbase key (owner decision, 2026-11-28), so regenerating revokes every machine's copy; reinstall and check all three.
- Rotate a machine's keys when the machine is lost, reinstalled or handed on, or when a value may have reached a log or a model's context. The owner creates the successor with the same name, the thread installs it through a secret card, `agent-access:check` passes, then the owner revokes the old key. A Stripe key rotates with "Rotate key".
- `.claude/hooks/refuse-boat-key-reads.ts` refuses an agent's read, copy or search of each file `lib/security/boat-key-access.ts` guards, `~/willert/` names included. `bun run guards:install-user` installs it for every repository; in WSL, also for the Windows desktop app.
- Agents get no Resend, R2 or Vercel API key: none can be limited to staging. They check mail through the app's records on DEV, files through the app's downloads, and Vercel through the Vercel MCP connector.

## Stop your own run

Stop only a PID your run recorded or use the tool's own stop. Process patterns can kill other agents' runs on the shared machine. The Tier 1 [pattern-kill hook](../../.claude/hooks/refuse-pattern-kill.ts) refuses `pkill`, `killall`, piped kill targets and targets from command substitutions. Record a background PID with `$!` in the same command.

## Background jobs

The three agent machines (`pc`, `mac`, `netcup`) share one setup and differ only in the jobs below. The netcup VM runs every job GitHub cannot; the PC and the Mac run only their own (owner decision 2026-12-19). The `ops/` scripts of `werk-flow/werkflow-planning` run from `~/code/werkflow-planning`, as systemd user timers on Linux and launchd agents on the Mac (`ops/install-mac.py`). `werkflow-uptime` is a system timer (`ops/uptime-install.sh`). The [production watcher](recovery-and-incidents.md#monitoring) runs on GitHub, and no machine holds its token.

| Job | Runs on |
| --- | --- |
| `worktree-cleanup`: removes finished worktrees and their branches, fast-forwards each root checkout's `main` and installs a changed `bun.lock` | Each machine, for itself |
| Load watch (`workstation-load`), [notifier](#keep-the-agents-moving) | Each machine, for itself; the notifier's GitHub read on the netcup VM |
| `boat-starts`: shares Boat's plan out by day, counts its starts, and raises [the Boat alerts](boat-budget.md#how-the-limit-works) | The netcup VM (a shared lease) |
| [CodeRabbit queue](coderabbit.md#the-coderabbit-queue), `ci-alert`, which also starts a late [production watcher](recovery-and-incidents.md#monitoring) run and the weekday release | The netcup VM (a shared lease) |
| `ci-usage`: every 10 minutes, counts `werk-flow`'s Actions minutes, by which `ci-alert` paces merges | The netcup VM |
| [Recovery rehearsal](recovery-and-incidents.md#recovery-rehearsal) | The netcup VM, beside its stack; no other copy |
| `report-dispatch`: starts one report thread per waiting [problem report](../features/problem-reports.md#current-product-baseline), blockers first; does nothing while the hand-out is off | The netcup VM, the one machine with the hand-out [file](environments.md#credentials) |
| `werkflow-uptime`: every 5 minutes, checks that PROD's and DEV's login pages and Supabase health endpoints answer | The netcup VM |
| `dev-deploy-alert`: opens a `CI alert` issue when `werkflow-uptime` misses twice in a row, and closes it on the next green pass | The netcup VM, beside `werkflow-uptime` |
| Mistake mining: every 30 days, a scheduled T3 task runs the [`mistake-mining` skill](../../.claude/skills/mistake-mining/SKILL.md), which files its planning issue | The netcup VM's T3 |

A root checkout (`~/code/<repository>`) on another branch, with changes, or with commits that `origin/main` lacks keeps its state, and `~/.local/state/worktree-cleanup.log` names it. A thread started at a project's root runs that checkout's hooks and skills, so leave each root on a clean `main`.

A lease is the ref `refs/leases/<job>` (`ops/lease.py`): its holder renews it every pass. A lease is read with `git fetch` and swapped with `git push --force-with-lease`, so it costs no GitHub API call. A shared lease carries its job's state, and no machine but the VM takes one. While the VM is down, its jobs wait and the other notifiers lack a GitHub snapshot; start a weekday release by hand ([release and rollback](environments.md#release-and-rollback)).

### Recurring jobs need the owner

A recurring T3 scheduled task, timer or launchd agent that wakes an agent needs the owner's OK first; a one-off scheduled task does not (owner decision 2026-12-19). It is Tier 3 until its [check](enforcement-ladder-backlog.md#testing-and-review) lands, and only the owner lifts it.

## Keep the agents moving

T3 Code wakes a thread when something it watches changes, such as a pull request or a child. It fails in known ways. A merge ends the watch without a wake. A watch stops after 10 comment-only wakes. A child's hand-back after its own review round never reaches its lead.

The notifier, `ops/notifier.py`, closes those gaps. It runs every 2 minutes on every machine, uses no AI, and reads its machine's T3 state read-only and the GitHub snapshot the netcup VM takes every 10 minutes. Every message it sends starts with `[notifier]`.

A thread with a run active or queued gets no message until its runs end. Then its notices arrive as one message, without those whose reason passed: a merge or close the thread has run since, a hand-back T3 delivered, an Owner queue nudge now asked in T3, a stall whose work moved or got a reason.

A thread busy for 30 minutes gets its notices anyway, but never while a `[notifier]` message already waits in its queue. The notifier never edits or cancels a queued message.

1. **It repairs what T3 dropped.** A thread hears once that a pull request it links merged, or that an issue or pull request it left a `Waiting: <threadId>` comment on closed. A child's hand-back that T3 never delivered reaches the lead with the child's final message.
2. **Every 10 minutes it checks the outcome.** Every open pull request and every lead that is not settled must be moving or have a reason to wait that T3 or GitHub shows. Moving means a thread of the lead's tree ran in the last 20 minutes, not started by the notifier. A reason is an open question to the owner ([question threads](../../.claude/skills/run-epic/SKILL.md#ask-the-owner) included), the thread snoozed, a `Waiting:` comment on an open item, an Actions run in progress, the pull request in the merge queue, or an unanswered CodeRabbit request. A snooze, a `Waiting:` comment, the merge queue or a CodeRabbit request stops counting once its item has not moved for 4 hours; an open owner question, a running Actions job and an owner pause (a trusted epic body line `Paused (owner, <date>) until <UTC time>: <threadId>`) count until they end. A `Waiting:` comment on a `ci-alert` issue needs its live owner. If nothing holds, the lead gets one message with the facts. The same item wakes at most once an hour. At the third stall in a row, the lead asks the owner.
3. **It raises one alert instead of many wakes.** When GitHub Actions has run nothing for 15 minutes while work waits for it, an alert issue goes to its own alert thread, which `ci-alert` starts, and that alert counts as every lead's reason to wait. An open pull request whose threads are all settled wakes their lead, or goes to an alert issue when no lead is left.
4. **It makes sure the owner's decisions reach the owner.** A lead whose "Owner queue" comment has no question open in T3 is told to ask.
5. **It waits out a provider's usage limit** (`ops/usage_limit.py`). A limited thread hears nothing until 10 minutes after the reset, its queued stall notices drop, and a lead's own limit is its reason to wait. T3 resumes a stopped thread at the reset, else the notifier tells it once. `ci-alert` and the review broker wake no limited thread; an alert owner's clocks restart at the reset. A Claude limit holds no Codex thread.

The netcup VM posts a daily line on the coordination issue. `tail ~/.local/state/notifier.log` shows each pass.

## Remove a finished worktree

T3 Code keeps a worktree after its thread is settled or deleted. Whoever settles a thread removes its worktree: a lead settles its finished children after it read their result ([`run-epic`](../../.claude/skills/run-epic/SKILL.md#5-merge-in-order)), and the coordinator settles finished top-level threads. A thread never removes the worktree it runs in.

1. Settle the thread (`t3_thread_organize`, `action: "settle"`). Find its checkout path and branch with `t3_worktree_list` and its `threadId`.
2. Keep the worktree, and say why in your status, while any of these holds:
   - the branch's PR is still open;
   - `git -C <path> status --porcelain` prints anything;
   - `git log <branch> --not --remotes` lists commits, and the PR did not merge;
   - another running thread works in the path.
3. Otherwise run `git worktree remove <absolute path>`, never with `--force`: it refuses a dirty tree.
4. When the PR merged or closed, run `git branch -D <branch>`.

Remove a kept worktree once its reason ends.
