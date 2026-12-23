#!/usr/bin/env bash
# Older branches fetch this path from origin/main before starting. Let them start,
# then force their deletion path before they can mark a used machine idle.
if [ "${1:-}" = record ]; then exit 0; fi
echo '[boat] wipe failed: runs now delete their machines' >&2
exit 1
