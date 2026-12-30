# Set up a machine

How to ready a machine for agent work, which background jobs each machine runs, and who removes a finished worktree. [Environments](environments.md) owns the backends, the env files and how to work in a worktree.

## Set up a new machine

1. Install Bun, Node 22.18 or later, git, the GitHub CLI and Docker. Every machine runs one Node major; `node -p process.features.typescript` must print `strip`. Install no global Supabase CLI: `bunx supabase` runs the repository's pinned CLI. On Windows, clone and work inside WSL Ubuntu. On Linux, add the working user to the `docker` group (`sudo usermod -aG docker "$USER"`, then sign in again), so agents run Docker without `sudo`.
   In every Claude Code user settings file, deny the claude.ai Supabase connector with `"deniedMcpServers": [{ "serverName": "claude.ai Supabase" }]`. On the PC that means both `~/.claude/settings.json` in WSL and `%USERPROFILE%\.claude\settings.json` on Windows. The repository's MCP hook refuses the connector only in sessions that run its hooks; the setting covers the rest, such as the desktop app.
   On an Apple Silicon Mac, run `softwareupdate --install-rosetta` and `brew install colima docker flock`, then `colima start --cpu 4 --memory 6 --disk 40 --vm-type vz --vz-rosetta --mount-type virtiofs` ([why Rosetta](standards-audit.md#keep-accepted-screens-as-visual-references)). Grow the VM only for a measured need. On AC power, `caffeinate -s` keeps the Mac awake for agents.
   `ops/install-mac.py` keeps both running. Restart them only with `launchctl kickstart -k gui/$(id -u)/app.werk-flow.colima`; an app that starts them stays "running in background". Codex needs `codex features disable daemon_auto_start`.
2. Install the machine's [agent keys](#agent-keys). The machine's thread opens one T3 secret card with a field per key, delivered as files, and the owner creates each key for this machine and pastes it in. The thread runs `bun run agent-keys:install -- <NAME>=<file> …` with the card's files: it writes the keys into the key file and refuses one out of its shape.
   Staging checks (`migrations:check`, `auth:check`, `advisors:check`, `types:check` and canary queries) use `SUPABASE_ACCESS_TOKEN` when set, otherwise the key file's `SUPABASE_DEV_ACCESS_TOKEN` (`lib/security/dev-management-api.ts`). `types:check` passes the token through the CLI's environment. Only [PROD inspection](environments.md#which-tool-reaches-what) reads production. Never use `supabase login`. It grants access to the whole account, including production. Never give the CLI an account token. Keep account tokens and production keys off agent machines except as allowed in step 3. Never commit or print a token. `agent-access:check` rejects a Supabase token that cannot reach staging or reaches production.
3. Get the staging `.env.local` from the owner's password manager and copy it to `.env.dev-backup`, mode 600. `.env.live-backup` holds PROD keys and stays in the owner's password manager outside their [production session](environments.md#work-on-production).
4. Each checkout configures the [staging MCP server](environments.md#which-tool-reaches-what) `supabase` in `.mcp.json` (approved in `.claude/settings.json`) and `.codex/config.toml`. Other projects get no server. Each session runs `scripts/mcp/supabase-dev.ts` from its checkout. The script allows only the staging ref and starts the server read-only with the key file's `SUPABASE_DEV_ACCESS_TOKEN`. While setup runs and the local CLI is absent, the script can use the server installed in the same repository's main checkout. Git must confirm the worktree link, and the installed version must match both checkouts' `package.json` pins. Otherwise the script waits for setup. The lookup and wait share one deadline. Setup failure or timeout prevents launch. The MCP hook reads the ref from the configuration. No token goes in the configuration or agent environment. Nobody signs in.
   - Register no `supabase` server in user scope: `claude mcp remove --scope user supabase`, and delete `[mcp_servers.supabase]` from `~/.codex/config.toml`.
   - Run `bun scripts/install-with-room.ts` in root and scratch checkouts. Setup reserves disk after checkout. Unhooked shells can bypass it.
   - Trust the root checkout in Codex; its worktrees inherit the trust. Start Codex at a checkout's root: the script path is relative.
   - For startup warnings, match the launch time in UTC against the checkout's ignored `.t3/supabase-mcp.*.json` files, newest at `0`. The revision is the launcher's SHA-256. Elapsed time resets after `restart`. A `spawned` event cannot confirm the handshake. A group-writable or world-writable `.t3` directory disables recording. Without a matching event, check the client separately for stale status.

   Verify in each tool, in a worktree: `list_tables` and `select 1` answer, and a write fails with SQLSTATE 25006. Outside this repository, no `supabase` server starts. Never add a server for PROD. Install no Vercel CLI: a signed-in CLI acts for the whole account, PROD included. After a change to `.codex/hooks.json`, the owner trusts it with `/hooks` in Codex on each machine; Codex skips an untrusted hook.
5. On `main`, run `bunx supabase start` and `bun run stack:sync`. Create `.env.local-stack-backup` from `supabase status`, then run `bun run env:local`.
6. Run `bunx playwright install --with-deps chromium` once.
7. CodeRabbit: `curl -fsSL https://cli.coderabbit.ai/install.sh | sh`. The owner signs in once with `coderabbit auth login`. `bun run review:doctor` confirms both. Agents install CodeRabbit only here.
8. Install the [background jobs](#background-jobs). `bun run room` reserves nothing.
9. Verify: `bun run agent-access:check` passes, `bun run migrations:check` passes, `bun run prod:inspect` fails and names the PROD inspection job, `bun scripts/check-r2.ts` passes, and `WERKFLOW_VERIFY_LOCAL=1 bun run test:verify --group golden:gg-00` passes beside `bun run test:server local`.
10. Copy "Setup worktree" from `t3.json` to T3 Code settings. Neither `t3.json` nor API `scripts` run it. On a headless host, put it in `projectScriptOverrides` and in `projectSettingsOverrides.<project>.defaultProjectScripts` of `~/.t3/userdata/settings.json`, then run `t3 service restart`. Verify: a thread launched there gets `.t3/setup-done` and `.env.local` in its worktree.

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

Agents hold four keys per machine (`pc`, `mac`, `netcup`) for staging and the Stripe sandbox, never for PROD or live Stripe, plus one shared Browserbase key. Revoking one machine's key leaves the others working. The keys live in `~/.config/werkflow/staging-agents.env` (on Windows in the WSL home), mode 600 in a 700 folder. `lib/security/staging-agent-keys.ts` owns the names and shapes, and reads the file for the process that uses a key, which never prints it. The owner creates every key ([step 2](#set-up-a-new-machine)). Agents never create, print or forward keys.

| Variable | Key name | Scope | Used by | Expires | Rotate or revoke |
| --- | --- | --- | --- | --- | --- |
| `SUPABASE_DEV_ACCESS_TOKEN` | `werkflow-DEV-agents-pc`, `werkflow-DEV-agents-mac`, `werkflow-DEV-agents-netcup` | [Access](../../.github/scripts/credential-expiry.tsv) | The staging MCP server ([step 4](#set-up-a-new-machine)) and staging checks ([step 2](#set-up-a-new-machine)) | [Tracked date](../../.github/scripts/credential-expiry.tsv) | `Renew` there. |
| `SUPABASE_DEV_SECRET_KEY` | `werkflow_dev_agents_<machine>` | Staging secret key | Journey test users and their rows | Never | WerkFlow App Staging → Project Settings → API Keys → the key’s row → Delete |
| `STRIPE_SANDBOX_KEY` | `werkflow-STAGING-agents-<machine>` | Sandbox restricted key (`rk_test_`). Write: Customers, Payment Methods, Setup Intents, Subscriptions, Invoices, Credit Notes, Refunds, Test Clocks. Read: Checkout Sessions, Payment Intents, Charges, Prices, Products, Events, Webhook Endpoints, Balance. Nothing else | Staging journeys in the sandbox | Never | The sandbox's API keys: the key's row, Delete |
| `VERCEL_STAGING_BYPASS_SECRET` | `werkflow-STAGING-agents-<machine>` | An extra Protection Bypass for Automation secret with this note, never the project's `VERCEL_AUTOMATION_BYPASS_SECRET` | The journeys' browser past staging's Vercel Authentication. Vercel accepts it on PROD's deployments too ([residual exposure](security.md#known-residual-exposure)); PROD's data still needs a PROD sign-in | Never | Deployment Protection, Protection Bypass for Automation: the secret's row, Revoke |
| `BROWSERBASE_API_KEY` | One key for all machines | Free plan, no card | [Research](../../.claude/skills/browserbase-research/SKILL.md) | Never | Settings: regenerate |

- `bun run agent-access:check` proves the file's modes and the keys' shapes, that the token reads staging but cannot write or reach production, that the secret key reads staging Auth, that the Stripe key answers `livemode: false`, that staging refuses a request without the bypass and passes one with it, and that Browserbase accepts its key. PROD's ref comes from [the cloud-backend table](environments.md#the-two-cloud-backends); `writeRefusedOutcome` says when a write counts as refused. The reach probe runs on any `SUPABASE_ACCESS_TOKEN` assignment in the checkout's env files, so an account-wide token fails. It also fails on a PROD key file or link in a worktree (`bun run prod-key:unlink` removes links unread), and on an unreadable env file or one not in mode 600. It prints names and `ok`, `failed` or `missing`, never a value.
- The free plan allows one Browserbase key (owner decision, 2026-11-28), so regenerating revokes every machine's copy; reinstall and check all three.
- Rotate a machine's keys when the machine is lost, reinstalled or handed on, or when a value may have reached a log or a model's context. The owner creates the successor with the same name and access, the thread installs it through a secret card, `agent-access:check` passes, then the owner revokes the old key. A Stripe key rotates with "Rotate key".
- `.claude/hooks/refuse-boat-key-reads.ts` refuses an agent's read, copy or search of each file `lib/security/boat-key-access.ts` guards, `~/willert/` names included. `bun run guards:install-user` installs it for every repository; in WSL, also for the Windows desktop app.
- Agents get no Resend, R2 or Vercel API key because none can be limited to staging. They check mail through the app's records on staging, files through the app's downloads, and Vercel through the Vercel MCP connector.

## Stop your own run

Stop only a PID your run recorded or use the tool's own stop. Process patterns can kill other agents' runs on the shared machine. The Tier 1 [pattern-kill hook](../../.claude/hooks/refuse-pattern-kill.ts) refuses `pkill`, `killall`, piped kill targets and targets from command substitutions. Record a background PID with `$!` in the same command.

## Background jobs

The PC and netcup run `~/code/werkflow-planning/ops/` through systemd user timers (`systemctl --user list-timers --all`). The Mac uses launchd (`ops/install-mac.py`). Jobs marked **opens** start agent threads. [Script models and fallback](https://github.com/werk-flow/werkflow-planning/blob/main/ops/models.md#threads-that-scripts-open) also cover question cards opened on demand.

| Machine | Job and schedule |
| --- | --- |
| All three | `workstation-load` checks load every minute. The [notifier](#keep-the-agents-moving) wakes existing threads every 2 minutes. Only netcup reads GitHub for it. |
| All three | `worktree-cleanup` removes finished worktrees and branches, updates clean roots and checks Boat key expiry. Daily at 05:00 on Linux and every 3 hours from 02:00 on the Mac. |
| Mac | At login, `app.werk-flow.colima` keeps Colima and the local stack running if installed. |
| netcup | Every minute `boat-starts` tracks [Boat usage](boat-budget.md#how-the-limit-works). Every 10 minutes `ci-usage` counts Actions minutes and [`coderabbit-queue`](coderabbit.md#the-coderabbit-queue) assigns reviews. |
| netcup | Every 10 minutes `ci-alert` checks which workflows are due and **opens** alert threads and cards for expiring keys. |
| netcup | Every 10 minutes `report-dispatch` **opens** one thread per waiting [problem report](../features/problem-reports.md#current-product-baseline), blockers first, when the [hand-out](environments.md#credentials) is on. |
| netcup | Every 5 minutes the `werkflow-uptime` system timer checks login and Supabase on production and staging. `dev-deploy-alert` opens an issue after two misses and closes it on recovery. |
| netcup | [Recovery rehearsal](recovery-and-incidents.md#recovery-rehearsal) at 04:00 Berlin on the first Monday of each quarter. T3 **opens** a [mistake mining](../../.claude/skills/mistake-mining/SKILL.md) thread every 30 days. |

| GitHub Actions | Schedule |
| --- | --- |
| GitHub cron | [Production watcher](recovery-and-incidents.md#monitoring) every 10 minutes. `ci-alert` starts a late run. The token stays on GitHub. |
| GitHub cron, UTC | Daily PROD inspection at 06:00 and ruleset checks at 06:20. Health checks on Mondays at 05:00. |
| `ci-alert`, Berlin | Full run on changed `main` every 6 hours between 06:00 and 20:00. Nightly at 17:00. [Release](environments.md#release-and-rollback) weekdays at 03:30. |
| `ci-alert`, UTC | Date look-ahead daily at 05:15. |

The `production-alert` workflow posts issues on request for missed releases, failed agent logins and expiring Boat keys.

The Google Drive finance script is documented in `werkflow-business`.

Keep each root checkout on clean `main` for threads that use its hooks and skills. Cleanup fast-forwards it and installs a changed `bun.lock`. See `~/.local/state/worktree-cleanup.log` for skipped roots.

Only netcup takes shared leases (`refs/leases/<job>` in `ops/lease.py`). While it is down, shared jobs wait and the other notifiers lack a GitHub snapshot. Start a [weekday release](environments.md#release-and-rollback) by hand.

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
5. **It handles usage limits.** The notifier can switch a stopped script thread to the other provider once per stop. The owner switches leads, children and personal threads. While a limit holds, the notifier drops stall notices and holds other messages. Alert owners keep their alerts and their clocks pause. T3 resumes stopped threads at reset unless disabled. If T3 scheduled no resume, the notifier sends one reminder 10 minutes later.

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
