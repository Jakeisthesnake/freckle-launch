# TODOS

Deferred from the /autoplan review of issue #1 (device harness).

## D1 (P1) Fence untrusted device-log fields before they reach a fix run
**What:** `bin/launch-fix:82` cats each device log verbatim into `LOG_BLOB`, `:116`
interpolates it into the agent prompt, and `:137` runs `claude -p
--dangerously-skip-permissions`. The `note` field is free text and
`POST /api/device-logs` has no auth, so text that reaches the log directory reaches
an unattended agent's prompt as if it were instructions.
**Why:** prompt injection into a run that can edit files, push branches, and open PRs.
**Pros:** closes the only remote-ish input path into the autonomous pipeline.
**Cons:** touches the fix-run pipeline, which no feature currently owns.
**Context:** partially mitigated in the harness (note capped at 4000 chars, control
characters stripped, `docs/DEVICE-LOG.md` marks `note`, `events[].message` and
`device.userAgent` UNTRUSTED). The remaining work is on the consuming side: wrap
`LOG_BLOB` in an untrusted-content envelope like `bin/gstack-issue-guard` does for
issue titles.
**Priority:** P1
**Effort:** S (human) / S (CC).  **Depends on:** nothing.

## D2 (P2) Run ./verify in CI
**What:** a GitHub Actions workflow running `./verify` on push and PR.
**Why:** today the gate only runs when a human or an agent remembers to run it.
**Pros:** the lane cannot silently rot.  **Cons:** first CI in the repo; needs a
decision about runners and whether other language lanes will share it.
**Context:** the TypeScript lane is the first lane that actually runs. Worth doing
once a second lane exists so the workflow is designed for the polyglot case.
**Priority:** P2
**Effort:** S / S.  **Depends on:** nothing.

## D3 (P3) Second-device and Android coverage
**What:** verify the harness on a non-SE device.
**Why:** every layout and permission assumption is currently SE-shaped.
**Cons:** explicitly out of scope in the feature request; no second device on hand.
**Priority:** P3
**Effort:** M / S.  **Depends on:** owning a second device.

## Completed

_Nothing yet._
