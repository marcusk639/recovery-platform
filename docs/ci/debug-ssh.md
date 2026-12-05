# SSH into the Claude workflows for debugging

recovery-platform · 2026-12-05 · Scope: `.github/scripts/debug-ssh.sh`, the "Debug SSH session" steps in
`.github/workflows/claude.yml` and `.github/workflows/claude-code-review.yml`

When a Claude workflow fails, re-run it with debug logging and you get a shell on the runner after the Claude step
finishes. From there you can read the real error, inspect the workspace and try commands by hand. Normal runs are
unchanged: the steps are skipped unless you ask for a session.

Only these two workflows have it. The jobs in `ci.yml` (tests, builds, the pr-review kit check) don't open a session;
debug those from their logs or by reproducing locally.

## Quick start

1. Once: make sure a public key on your GitHub account matches a private key on your machine (section 1).
2. As the repository owner, re-run the failed run with debug logging:
   `gh run rerun <run-id> --failed --debug`, or **Re-run jobs** → tick **Enable debug logging** in the UI.
3. In the browser, open the job and expand **Debug SSH session**. Copy the `ssh -J …` line from the box and run it.
   Check the two fingerprints against the box before you type `yes`.
4. Look around (section 3), copy off anything you want to keep (section 3), then `touch ~/end-session`.

---

## 1. One-time setup

Nothing is required if the private key you SSH with matches a public key on your GitHub account
(github.com/settings/keys). The script then trusts `https://github.com/<repo owner>.keys`.

To use other keys, or to stop trusting every key on your GitHub account, set a repository **variable**. It is not a
secret: the value is public keys, and the pr-review kit refuses any secret in the review workflow other than its own
inputs.

1. Print the public key you want to use: `cat ~/.ssh/id_ed25519.pub` (or create one with
   `ssh-keygen -t ed25519`).
2. GitHub → recovery-platform → Settings → Secrets and variables → Actions → **Variables** tab →
   **New repository variable**.
3. Name it `DEBUG_SSH_AUTHORIZED_KEYS`. For the value, paste one or more public keys, one per line.

When that variable is set, only those keys are accepted and your GitHub keys are ignored. A repository _secret_ with
that name is not read; if you created one for an earlier version of this setup, delete it and create the variable.

You need an OpenSSH client that supports `-J` (OpenSSH 7.3 or later; macOS and Linux have one).

**Do not** set the `ACTIONS_RUNNER_DEBUG` or `ACTIONS_STEP_DEBUG` secret or variable permanently. Either one turns
on debug mode for every run, and every run you start would then wait for an SSH session.

## 2. Open a session

1. Open the failed run: GitHub → Actions → **Claude Code** or **PR Review** → the run.
2. Click **Re-run jobs** → **Re-run failed jobs** (or **Re-run all jobs**).
3. Tick **Enable debug logging**, then **Re-run jobs**. You must be signed in as the repository owner. A re-run
   started by anyone else never opens a session.

   From a terminal instead, with `gh` signed in as the owner: `gh run list --workflow claude-code-review.yml` (or
   `claude.yml`) to find the run id, then `gh run rerun <run-id> --failed --debug`.

4. Open the job **in the browser**: `gh run view --log` can't show it, because GitHub serves a job's log through
   the API only after the job finishes, and this one is waiting for you. Expand **Debug SSH session** once the Claude step (or
   Publish, for PR Review) has finished. It prints a box like this:

```
================================ SSH SESSION OPEN ================================
Connect (from a machine holding one of the authorized private keys):

  ssh -J gh-1234567890-3f9a…@ssh-j.com runner@runner

First connection: check the two host keys ssh asks you to trust.
  ssh-j.com:  SHA256:…
  runner:     SHA256:…
...
Closes by itself in 30 minutes.
==================================================================================
```

5. Copy the `ssh -J …` line and run it in your terminal. On first use, ssh asks you to trust two host keys. Check
   each fingerprint against the box before you type `yes`. The `runner` key is new for every run, so
   `ssh -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/dev/null -J …` saves clutter in
   `~/.ssh/known_hosts` if you prefer not to keep it.

**A re-run runs the Claude step again.** For **Claude Code**, Claude processes the same `@claude` comment again,
so it may reply or push a second time. For **PR Review**, the review runs and publishes again. If you only want
the runner state, re-run while the cause is still broken (as with an expired token, where Claude stops in the
first second).

## 3. What to look at

Your SSH shell does not inherit the workflow's environment. The script exports `RUNNER_TEMP` and `GITHUB_WORKSPACE`
for interactive shells, so the paths below work as written once you are logged in. A one-off remote command
(`ssh … 'cmd'`) or `scp` doesn't get them; use the absolute paths the box prints (on GitHub's Ubuntu runners,
`RUNNER_TEMP` is `/home/runner/work/_temp`).

| Path                                            | What it holds                                                                                                                                                                             |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `$RUNNER_TEMP/claude-execution-output.json`     | The Claude step's full result, including the **error message the job log hides** (e.g. an invalid token or usage limit). Read it with `jq . "$RUNNER_TEMP/claude-execution-output.json"`. |
| `$GITHUB_WORKSPACE`                             | The checked-out repository (the PR head for PR Review).                                                                                                                                   |
| `$RUNNER_TEMP/debug-pr-review/`                 | PR Review only: the review's working files (prompts, `findings.json`, `inline.json`), copied before Publish deletes them. Owned by root, so use `sudo`.                                   |
| `~/.claude/`                                    | Claude Code's settings and session logs for the run.                                                                                                                                      |
| `$RUNNER_TEMP/debug-ssh/sshd.log`, `tunnel.log` | The session's own logs, if connecting misbehaves.                                                                                                                                         |

To try Claude by hand, the workflow's secrets are **not** in your shell. Paste a token of your own (from
`claude setup-token`) for the session only:

```bash
read -rs CLAUDE_CODE_OAUTH_TOKEN && export CLAUDE_CODE_OAUTH_TOKEN
~/.local/bin/claude -p "say hi"    # the path claude-code-action installs to
```

You have passwordless `sudo`, as the workflow does. Nothing you change survives the run.

**Copy off what you want to keep before you end the session**: the runner is deleted when the job finishes. From
your own machine, in a second terminal, reusing the namespace from the box:

```bash
J=gh-1234567890-3f9a…@ssh-j.com    # from the box
scp -J "$J" runner@runner:/home/runner/work/_temp/claude-execution-output.json .
ssh -J "$J" runner@runner 'sudo tar -C /home/runner/work/_temp -czf - debug-pr-review' >debug-pr-review.tgz
```

Treat what you copy as sensitive: review prompts and Claude's output can quote PR code, and logs can hold tokens.
Keep it out of the repository and delete it when you are done.

## 4. End the session

End it as soon as you have what you need: while it is open, anyone holding an authorized key has the run's
permissions (section 6), and the runner minutes count against the account.

- From the session: `touch ~/end-session`. The step ends within 10 seconds and the job finishes.
- Or cancel the run in the GitHub UI.
- Otherwise it closes itself after **30 minutes** (Claude Code) or **20 minutes** (PR Review). PR Review's job has a
  30-minute limit that includes the review, so its session can end sooner.

Ending the session doesn't change the job's result: a run that failed in the Claude step stays failed.

## 5. VS Code

Remote-SSH works over the same path. Add this to `~/.ssh/config`, replacing the namespace with the one from the
box (it changes every run):

```
Host gh-runner
  HostName runner
  User runner
  ProxyJump gh-1234567890-3f9a…@ssh-j.com
```

Then use **Remote-SSH: Connect to Host… → gh-runner** and open `/home/runner/work/recovery-platform/recovery-platform`.

## 6. How it works and why it's safe

- **Same design as [lexbritvin/ssh-session-action](https://github.com/lexbritvin/ssh-session-action)**, without
  using it. That action is a wrapper around five other actions on moving `@v2`/`@v3` tags (four by the same
  author, plus `srz-zumix/post-run-action`), so pinning it doesn't pin what runs. Both jobs have
  `id-token: write`, so any step can trade an OIDC token for the Claude GitHub App token with write access. Here
  the session uses only OpenSSH, which is already on the runner, and `.github/scripts/debug-ssh.sh`, which is
  reviewed in this repository.
- **Login:** a fresh `sshd` on `127.0.0.1:2222`, public-key login only (no passwords, no root), for the runner
  user only, with the keys from section 1. Its host key is generated per run.
- **Reaching it:** `ssh -R` publishes that port on the public jump host `ssh-j.com` under a random namespace
  (`gh-<run id>-<16 hex chars>`). ssh-j.com lets only that same namespace reach the published host. SSH is
  end-to-end through the jump host, so ssh-j.com sees only encrypted traffic, and its own host key is pinned in
  the script. The namespace is printed in the job log. Anyone who can read the logs can reach the login prompt,
  but still needs an authorized key.
- **Who can open one:** the step runs only when debug logging is on and the re-run was started by the repository
  owner (`github.triggering_actor == github.repository_owner`). In `claude.yml` it also requires the e2e-fix
  lookup to have succeeded and found a normal branch (`steps.pr-head.outputs.skip == 'false'`), so agent-authored
  `e2e-fix/*` PRs never get a session. `.github/scripts/verify-workflow-hardening.sh` checks that rule.
- **PR Review's Publish** holds the ledger key and the advisory token, and refuses to run if a review process
  survives. The session starts only **after** Publish, so no session is open while those keys are in use. The
  script is read from the PR's base commit, so PR branches created before it existed still get a session. The
  one exception is the PR that adds it, whose base doesn't have it yet.
- **What someone in the session can reach:** everything on the runner, as the workflow can, including the
  workspace and anything a step left behind. Treat a session like holding the workflow's permissions for that
  run. That is why only the owner's re-runs open one.

## 7. Troubleshooting

| Symptom                                                                | Cause and fix                                                                                                                                                                                                           |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Step skipped                                                           | Debug logging wasn't ticked, someone other than the owner started the re-run, the run was cancelled, or (Claude Code) the run was for an `e2e-fix/*` branch.                                                            |
| `No usable public key`                                                 | `DEBUG_SSH_AUTHORIZED_KEYS` is empty or malformed, and your GitHub account has no SSH keys. See section 1.                                                                                                              |
| `Tunnel to ssh-j.com failed`                                           | ssh-j.com is unreachable or rejected the tunnel. The log shows ssh's error. Re-run. If ssh-j.com changed its host key, check the new key (`ssh-keyscan -t ed25519 ssh-j.com`) and update `JUMP_HOST_KEY` in the script. |
| `Permission denied (publickey)`                                        | Your client offered a key that isn't authorized. Pass it explicitly: `ssh -i ~/.ssh/<key> -J … runner@runner`.                                                                                                          |
| `Host key verification failed` for `runner`                            | A stale entry from an earlier run. Remove it with `ssh-keygen -R runner`, or connect with `-o UserKnownHostsFile=/dev/null`.                                                                                            |
| PR Review: `fatal: path '.github/scripts/debug-ssh.sh' does not exist` | The PR's base commit predates the script. Rebase the PR onto `main`.                                                                                                                                                    |
