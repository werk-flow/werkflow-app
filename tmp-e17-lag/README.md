# Measure warm sidebar navigation

Use a fresh Linux worktree of the revision to measure. Copy this directory into its root. Wait for `.t3/setup-done`. You need Docker group membership, Playwright Chromium, and the shared local Supabase stack at loopback. The app and stack must pass Realtime parity.

The adapter requires the original private sidebar probe. This machine keeps it at `~/.local/share/werkflow/sidebar-lag/204c9d9e58/base.ts`. On another machine, set `SIDEBAR_PROBE` to that file's absolute path. The adapter checks its digest and writes the adapted copy under the ignored `.agent-logs` directory.

1. Run `bun install --frozen-lockfile`, then `bun run test:server local`. Keep that production build running for all roles.
2. In another terminal at the same root, run each command separately.

   ```sh
   bun tmp-e17-lag/measure.ts admin
   bun tmp-e17-lag/measure.ts buero
   bun tmp-e17-lag/measure.ts employee
   ```

3. Check each role's `results.json` for one warm-up, five samples per route, and no errors. Check the two admin captures for visible content. Keep captures and logs private.
4. Confirm each cleanup prints `remaining 0`. Stop only your server by its PID.

Each role seeds the typical profile and holds the exclusive stack lock. Before each page, the collector requires one-minute load below 10. It releases the lock while waiting. Cleanup checks ownership, removes the run's organizations through local SQL, and calls the test helper to remove users and mail.
