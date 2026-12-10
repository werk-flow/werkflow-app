#!/bin/sh
# Runs the read guard for a Claude session on Windows, which starts this script through wsl.exe
# (lib/security/user-guard-install.ts):
#
#   refuse-boat-key-reads-from-windows.sh <timeout> <deadline seconds> <bun> <guard>
#
# The guard answers a refusal as Claude Code's deny decision on stdout. Every way it can fail here,
# a missing program, a crash or the deadline, becomes that deny decision too, with exit 0, so the
# call is refused on every Claude Code version, also one without the hook's `onFailure` field, and
# whichever Windows shell started wsl.exe.
# The answer is held until the guard ends, so a guard stopped mid-answer leaves no broken JSON.
answer=$("$1" -k 2 "$2" "$3" "$4" --json)
code=$?
if [ "$code" -eq 0 ]; then
  [ -z "$answer" ] || printf '%s\n' "$answer"
  exit 0
fi
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Refused: the read guard failed or timed out in WSL (exit %s), so it cannot rule out a read of a guarded file."}}\n' "$code"
exit 0
