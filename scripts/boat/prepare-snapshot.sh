#!/usr/bin/env bash
# Runs on the Boat machines of scripts/boat/build-snapshot.ts, one step on each
# (docs/technical/boat-verification.md#rebuild-the-snapshot). Nothing of the owner's goes onto them.
# Usage: prepare-snapshot.sh <step> <machine the snapshot is saved from> <seed commit> <Bun version>
#   images   starts the local Supabase stack once and writes its images to ~/stack-images.txt
#   machine  leaves the machine ready to be saved as the verification snapshot: pinned Bun, the
#            Playwright browser, a clone of the public repository with its dependencies, and the
#            images that the uploaded ~/stack-images.txt names, as a file
#   trial    starts the stack on a machine that came from that snapshot
set -euo pipefail

step="$1"
built_on="$2"
seed_commit="$3"
bun_version="$4"
seed="$HOME/werkflow-seed"
log() { printf '[snapshot] %s\n' "$*"; }

start_stack() {
  log "starting the local Supabase stack"
  docker network create --label com.supabase.cli.project=werkflow-app \
    --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 supabase_network_werkflow-app >/dev/null
  SUPABASE_INTERNAL_IMAGE_REGISTRY=ghcr.io bunx supabase start --exclude studio,imgproxy >/dev/null
}

if [ "$step" = trial ]; then
  export PATH="$HOME/.bun/bin:$PATH"
  if [ "$(cat "$HOME/built-on")" != "$built_on" ]; then
    log "this machine came from an older snapshot"
    exit 1
  fi
  cd "$seed"
  # As long as a run waits (service_limit, remote-verify.sh).
  timeout 180 bash -c 'until docker info >/dev/null 2>&1; do sleep 1; done'
  docker load --quiet --input "$HOME/supabase-images.tar"
  start_stack
  log "a machine from the snapshot starts its stack"
  exit 0
fi

# The base image signs coding-agent CLIs in on start. This machine needs none, and no agent
# credential may live on it.
log "agent CLI folders before removal:"
for path in ~/.claude ~/.claude.json ~/.codex ~/.gemini ~/.config/opencode ~/.local/share/opencode \
  ~/.cursor ~/.config/amp ~/.local/share/amp ~/.pi ~/.config/ascii/boat; do
  if [ -e "$path" ]; then
    log "  removing $path"
    rm -rf "$path"
  fi
done

# The base image carries an Android container image the runs never use.
for image in $(docker images --format '{{.Repository}}:{{.Tag}}' | grep -i redroid || true); do
  log "removing image $image"
  docker ps -aq --filter "ancestor=$image" | xargs -r docker rm -f >/dev/null
  docker rmi -f "$image" >/dev/null
done

# Playwright keeps browsers in ~/.cache by default, which a snapshot does not save.
if ! head -n 1 ~/.bashrc | grep -q PLAYWRIGHT_BROWSERS_PATH; then
  sed -i '1i export PLAYWRIGHT_BROWSERS_PATH="$HOME/.local/share/ms-playwright"' ~/.bashrc
fi
export PLAYWRIGHT_BROWSERS_PATH="$HOME/.local/share/ms-playwright"

if [ "$(~/.bun/bin/bun --version 2>/dev/null || true)" != "$bun_version" ]; then
  log "installing Bun $bun_version"
  curl -fsSL https://bun.sh/install | bash -s "bun-v$bun_version" >/dev/null
fi
grep -q 'bun/bin' ~/.bashrc || sed -i '2i export PATH="$HOME/.bun/bin:$PATH"' ~/.bashrc
export PATH="$HOME/.bun/bin:$PATH"
log "bun $(bun --version), node $(node --version 2>/dev/null || echo missing), docker $(docker --version)"

# The stack's ports sit inside Linux's default ephemeral range; keep outgoing connections off them,
# as CI does (.github/actions/local-stack/action.yml).
echo 'net.ipv4.ip_local_port_range = 55000 65000' | sudo tee /etc/sysctl.d/60-werkflow-ports.conf >/dev/null
sudo sysctl -q -w net.ipv4.ip_local_port_range="55000 65000"

log "cloning the public repository"
rm -rf "$seed"
git clone --quiet https://github.com/werk-flow/werkflow-app.git "$seed"
cd "$seed"
git checkout --quiet --detach "$seed_commit"
bun install --frozen-lockfile >/dev/null

if [ "$step" = images ]; then
  start_stack
  docker ps --filter label=com.supabase.cli.project=werkflow-app --format '{{.Image}}' | sort -u > "$HOME/stack-images.txt"
  exit 0
fi

bunx playwright install --with-deps chromium >/dev/null

# Boat copies Docker's volumes and containers while a machine runs, and puts them back on each new
# machine while a run already starts its own stack; a build that removed them before the save still
# broke every run. So no stack ever runs on this machine. Boat also pulls a registry image again at
# every start, so the images travel as a file, which remote-verify.sh loads.
log "saving the stack images"
xargs -P 4 -n 1 docker pull --quiet < "$HOME/stack-images.txt"
xargs docker save --output "$HOME/supabase-images.tar" < "$HOME/stack-images.txt"
printf '%s\n' "$built_on" > "$HOME/built-on"
ls -l "$HOME/supabase-images.tar"
log "ready to save"
