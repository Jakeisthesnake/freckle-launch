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
