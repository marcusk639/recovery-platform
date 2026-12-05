#!/usr/bin/env bash
# Opens an SSH session into this GitHub-hosted runner, for debugging a workflow
# after its main step ran. Same design as lexbritvin/ssh-session-action
# (OpenSSH server on the runner, reverse tunnel through the public ssh-j.com
# jump host) but only OpenSSH, no third-party actions: these jobs can mint the
# Claude App token through OIDC, so nothing unpinned runs in them.
# Usage and setup: docs/ci/debug-ssh.md.
#
# Env: DEBUG_SSH_AUTHORIZED_KEYS  public keys allowed to log in, one per line;
#                                 empty = the repo owner's keys from github.com
#      DEBUG_SSH_MINUTES          session length before it closes itself (default 30)
set -euo pipefail

MINUTES="${DEBUG_SSH_MINUTES:-30}"
PORT=2222
DIR="$RUNNER_TEMP/debug-ssh"
END_FILE="$HOME/end-session"
JUMP=ssh-j.com
# Pinned: checked with ssh-keyscan and against the ssh-session-action example.
JUMP_HOST_KEY='ssh-j.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIiyFQuTwegicQ+8w7dLA7A+4JMZkCk8TLWrKPklWcRt'
# ssh-j.com only lets the same username reach a published host, so a random one
# keeps others off the login prompt. The key-only sshd below is the real lock.
NAMESPACE="gh-${GITHUB_RUN_ID}-$(openssl rand -hex 8)"
ALIAS=runner
LOGIN_USER="$(id -un)"

mkdir -p "$DIR"
chmod 700 "$DIR"

keys="${DEBUG_SSH_AUTHORIZED_KEYS:-}"
if [ -z "$keys" ]; then
  echo "DEBUG_SSH_AUTHORIZED_KEYS is not set; using github.com/${GITHUB_REPOSITORY_OWNER}.keys"
  keys="$(curl -fsSL "https://github.com/${GITHUB_REPOSITORY_OWNER}.keys")"
fi
printf '%s\n' "$keys" >"$DIR/authorized_keys"
chmod 600 "$DIR/authorized_keys"
if ! ssh-keygen -l -f "$DIR/authorized_keys" >/dev/null 2>&1; then
  echo "::error::No usable public key: set DEBUG_SSH_AUTHORIZED_KEYS or add a key to the owner's GitHub account."
  exit 1
fi

if [ ! -x /usr/sbin/sshd ]; then
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq openssh-server >/dev/null
  # The package starts its own sshd on port 22; only ours should run.
  sudo systemctl disable --now ssh.socket ssh.service >/dev/null 2>&1 || true
fi
sudo mkdir -p /run/sshd

ssh-keygen -q -t ed25519 -N '' -f "$DIR/host_ed25519"
cat >"$DIR/sshd_config" <<EOF
Port $PORT
ListenAddress 127.0.0.1
HostKey $DIR/host_ed25519
PidFile $DIR/sshd.pid
AuthorizedKeysFile $DIR/authorized_keys
AuthenticationMethods publickey
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
# Without PAM, sshd refuses key logins to an account with a locked password,
# which a runner user may have. ssh-server-action sets this too.
UsePAM yes
PermitRootLogin no
AllowUsers $LOGIN_USER
StrictModes no
AllowTcpForwarding yes
X11Forwarding no
EOF
sudo /usr/sbin/sshd -t -f "$DIR/sshd_config"
sudo /usr/sbin/sshd -f "$DIR/sshd_config" -E "$DIR/sshd.log"

cleanup() {
  [ -f "$DIR/tunnel.pid" ] && kill "$(cat "$DIR/tunnel.pid")" 2>/dev/null || true
  [ -f "$DIR/sshd.pid" ] && sudo kill "$(cat "$DIR/sshd.pid")" 2>/dev/null || true
}
trap cleanup EXIT

# sshd gives login shells a clean environment, so the session would not have
# the paths docs/ci/debug-ssh.md uses. Interactive shells read ~/.bashrc.
printf 'export RUNNER_TEMP=%q GITHUB_WORKSPACE=%q\n' "$RUNNER_TEMP" "$GITHUB_WORKSPACE" >>"$HOME/.bashrc"

printf '%s\n' "$JUMP_HOST_KEY" >"$DIR/known_hosts"
ssh-keygen -q -t ed25519 -N '' -f "$DIR/client_ed25519"
ssh -N \
  -i "$DIR/client_ed25519" \
  -o UserKnownHostsFile="$DIR/known_hosts" -o StrictHostKeyChecking=yes \
  -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
  -R "$ALIAS:22:127.0.0.1:$PORT" "$NAMESPACE@$JUMP" >"$DIR/tunnel.log" 2>&1 &
echo $! >"$DIR/tunnel.pid"
sleep 5
if ! kill -0 "$(cat "$DIR/tunnel.pid")" 2>/dev/null; then
  echo "::error::Tunnel to $JUMP failed:"
  cat "$DIR/tunnel.log"
  exit 1
fi

cat <<EOF

================================ SSH SESSION OPEN ================================
Connect (from a machine holding one of the authorized private keys):

  ssh -J $NAMESPACE@$JUMP $LOGIN_USER@$ALIAS

First connection: check the two host keys ssh asks you to trust.
  $JUMP:  $(ssh-keygen -l -f "$DIR/known_hosts" | awk '{print $2}')
  $ALIAS: $(ssh-keygen -l -f "$DIR/host_ed25519.pub" | awk '{print $2}')

Workspace:  $GITHUB_WORKSPACE
Run files:  $RUNNER_TEMP   (claude-execution-output.json holds Claude's result)
End now:    touch ~/end-session   (or cancel the run)
Closes by itself in $MINUTES minutes.
==================================================================================

EOF

deadline=$((SECONDS + MINUTES * 60))
while [ ! -e "$END_FILE" ] && [ "$SECONDS" -lt "$deadline" ]; do
  if ! kill -0 "$(cat "$DIR/tunnel.pid")" 2>/dev/null; then
    echo "::warning::Tunnel to $JUMP dropped; session closed."
    cat "$DIR/tunnel.log"
    break
  fi
  sleep 10
done
echo "Session ended."
