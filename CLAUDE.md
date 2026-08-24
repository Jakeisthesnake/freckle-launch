# freckle-launch

Seeing how far agentic coding can go on the freckle project.

Polyglot by design — Python, C++, Rust, and TypeScript are all expected to
land here eventually. Nothing is committed to yet.

## Verification

<!-- gstack:verify: ./verify -->

`./verify` is the single source of truth for "is this repo green?" It runs one
lane per language, and a lane only runs if its marker file exists:

| Lane | Marker | Command |
|------|--------|---------|
| python | `pyproject.toml`, `setup.py`, or `tests/test_*.py` | `python3 -m pytest -q` |
| rust | `Cargo.toml` | `cargo test --quiet` |
| c++ | `CMakeLists.txt` | cmake configure + build + `ctest` |
| typescript | `package.json` with a `test` script | `npm test` |

**Adding a language means adding its lane to `./verify`.** A language with no
lane is a language with no safety net — the gate cannot protect code it never
runs. Treat "wire up the test lane" as part of introducing a language, not as
follow-up work.

Right now no lane exists, so `./verify` exits 0 with a warning. That is a
deliberate bootstrap concession, not a passing grade.

## Autonomous run rules

These apply when this repo is worked on unattended.

When `SPAWNED_SESSION: true` and you auto-choose a recommended option instead
of asking, log it before continuing:

```bash
~/.claude/skills/gstack/bin/gstack-decision-log '{
  "decision":"<what you chose>",
  "rationale":"<why — and name the options you rejected>",
  "scope":"branch","source":"agent","confidence":<1-10>}'
```

Set `confidence` honestly:

- **8-10** — you would defend this to a senior engineer
- **4-7** — a reasonable call that could have gone the other way
- **1-3** — a guess

End the run with a completion report: what shipped, decisions made, anything
uncertain. List every auto-chosen decision with its confidence, and repeat
anything **5 or below** under a `Needs review` heading at the top. That heading
is the first thing read the next morning — put real doubts in it rather than
smoothing them over.

Cross-language choices (a shared build system, an FFI boundary, a wire format
between components) are architecture, not turn-level detail. Those are worth
stopping for even when stopping ends the run.

## Autonomous feature requests

A feature request is a markdown file in `docs/feature-requests/`.
`bin/launch-autonomous <file>` runs one to a PR without supervision:

```
/spec --no-execute → /autoplan → implement → ./verify → /review → /ship
```

### Definition of done

"Do whatever you need to make it work" is not a finish line. It is how a run
ends with a confident report and no working code. A feature is done when every
line below is true. Anything you cannot make true belongs in `Needs review`
with the reason — never silently dropped, and never restated as done.

1. **`./verify` is green AND a lane actually ran.** The "NO LANES RAN" warning
   is a failure, not a pass. If this is the first code in a new language,
   adding that language's lane to `./verify` is part of the feature.
2. **Every new test failed before the change and passes after.** Write it,
   watch it fail, then implement. A test that passes against an empty
   implementation is worse than no test, because it launders confidence.
3. **The spec's failure modes have tests** — empty, null, huge, duplicated,
   called twice, called out of order, called by the wrong caller.
4. **Anything with a UI was seen, not assumed.** Run it, drive it with `/qa` or
   `/browse`, write screenshots to `docs/screenshots/<feature>/`, and link them
   in the PR. Attach only screenshots you actually looked at and can describe.
5. **Anything touching hardware, a network service, or a paid API has a fake**
   the test lane uses. The real path is either exercised for real or named as
   unexercised in the completion report. Never report simulated hardware as
   working hardware.
6. **`/review` ran on the final diff** and each finding is fixed or declined
   with a stated reason.
7. **The PR body contains `Closes #<N>`** for the issue `/spec` filed.

### Stop conditions

Stop and write the report. Do not auto-decide past these:

- The work needs a language, build system, FFI boundary, or wire format this
  repo has not committed to (see **Autonomous run rules** above).
- The acceptance criteria cannot be met without changing what was asked for.
  Report the conflict; do not quietly redefine the goal to something reachable.
- The same failure survives three genuinely different fixes. Three variations
  on one idea count as one. Write up what you learned and stop.
- A stop condition itself is ambiguous. Ambiguity resolves toward stopping.

Ending a run early with an honest blocker is a success. It costs one morning.
A green report over unverified work costs the trust that makes unattended runs
worth doing at all.

## Skill routing

When the user's request matches an available skill, invoke it via the Skill tool. When in doubt, invoke the skill.

Key routing rules:
- Product ideas/brainstorming → invoke /office-hours
- Strategy/scope → invoke /plan-ceo-review
- Architecture → invoke /plan-eng-review
- Design system/plan review → invoke /design-consultation or /plan-design-review
- Full review pipeline → invoke /autoplan
- Bugs/errors → invoke /investigate
- QA/testing site behavior → invoke /qa or /qa-only
- Code review/diff check → invoke /review
- Visual polish → invoke /design-review
- Ship/deploy/PR → invoke /ship or /land-and-deploy
- Save progress → invoke /context-save
- Resume context → invoke /context-restore
- Author a backlog-ready spec/issue → invoke /spec
