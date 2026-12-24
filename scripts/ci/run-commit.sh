#!/usr/bin/env bash
# scripts/ci/run-commit.ts as an executable, for `scripts/ci/queue.ts --runner` and `--main-runner`.
exec bun "$(dirname "${BASH_SOURCE[0]}")/run-commit.ts" "$@"
