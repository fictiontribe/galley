#!/bin/sh
# Starts the server as the unprivileged "node" user, whatever the host did
# with the volume.
#
# Started as node already (docker-compose.yml sets `user:`; so does
# `docker run --user node`): nothing to do, root is never involved.
#
# Started as root (hosts that mount a fresh volume owned by root and give no
# way to choose the user): hand the data folder to node once, then give up
# root and every capability for good before the server — and the site's own
# build and preview after it — run.
set -eu

DATA="${GALLEY_HOME:-/data}"

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA"
  # Only when the folder isn't node's yet: a restart must not walk a large checkout.
  if [ "$(stat -c %u "$DATA")" != "$(id -u node)" ]; then
    chown -Rh node:node "$DATA"
  fi
  # The editor's own copy of the repository, when it has a folder of its own: node's alone. Never through a link:
  # root would change whatever it points at (the editor refuses a link there anyway).
  if [ -n "${GALLEY_MIRROR_DIR:-}" ] && [ ! -L "$GALLEY_MIRROR_DIR" ]; then
    mkdir -p "$GALLEY_MIRROR_DIR"
    if [ "$(stat -c %u "$GALLEY_MIRROR_DIR")" != "$(id -u node)" ]; then
      chown -Rh node:node "$GALLEY_MIRROR_DIR"
    fi
    chmod 700 "$GALLEY_MIRROR_DIR"
  fi
  exec setpriv --reuid=node --regid=node --init-groups --no-new-privs --inh-caps=-all --bounding-set=-all -- "$@"
fi

exec "$@"
