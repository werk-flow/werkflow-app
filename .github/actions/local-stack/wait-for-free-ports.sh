#!/usr/bin/env bash
# Usage: wait-for-free-ports.sh <lowest port> <highest port> <seconds>
# Names every connection that holds one of the ports on loopback and waits, bounded, until none does.
#
# Linux refuses to bind a loopback port while a connection holds it, and for 60 s after that
# connection closed (TIME-WAIT). Three queue runs lost `supabase start` to that, each on the
# database's port (werk-flow/werkflow-planning#1229). The wait ends as soon as the ports are free. It
# decides nothing: after the last second the stack starts anyway, once, and its own error stands
# beside the holder's name.
set -uo pipefail
low=$1 high=$2 limit=$3

# Only an address that a loopback bind clashes with, and never the other side: the log is public. `ss`
# writes a socket on every address as `*`, and one on every IPv6 address alone, which does not clash, as
# `[::]`. A probe that stalls counts as unreadable after 5 s, so it cannot hang the job.
holders() {
  sudo -n timeout 5 ss -tanpH "( sport >= :$low and sport <= :$high )" | awk '
    $4 ~ /^(127\.0\.0\.1|0\.0\.0\.0|\*|\[::ffff:(127\.0\.0\.1|0\.0\.0\.0)\]):/ {
      holder = ""
      for (field = 6; field <= NF; field++) holder = holder " " $field
      print $1, $4 (holder == "" ? " no process" : holder)
    }'
}

seen=""
while :; do
  if ! held="$(holders)"; then
    echo "::warning::The holders of ports $low to $high cannot be read; going on without the check."
    exit 0
  fi
  if test -z "$held"; then
    test -z "$seen" || echo "Ports $low to $high are free after ${SECONDS} s."
    exit 0
  fi
  while IFS= read -r line; do
    grep -qxF -- "$line" <<< "$seen" && continue
    echo "Holds a port of the stack: $line"
    seen+="$line"$'\n'
  done <<< "$held"
  if test "$SECONDS" -ge "$limit"; then
    test "$limit" = 0 || echo "::warning::Ports $low to $high are still held after ${limit} s."
    exit 0
  fi
  sleep 1
done
