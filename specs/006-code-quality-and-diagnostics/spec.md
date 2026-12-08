# Code Quality and Diagnostics Specification

Follow-up to the 1.8.0 drift work (spec 005) and to the two reviews of 2026-12-08
(`Reviews/2026-12-08-code-quality-audit.md`, `planning_docs/omp-t3-ux-and-features-review-2026-12-08.md`).
This work order removes duplication and dead code, makes the diagnostics state the real contract,
and adds the two upgrades that need no change in T3 Code. Behavior for every frame T3 Code
exchanges with omp stays the same except where a requirement says so.

## Requirements

- FR1: One module, `src/frames.js`, owns the helpers that were hand-copied across modules:
  the two-spacing field probe (`frameHas`), request-id extraction (`requestIdOf`), provider-prefix
  stripping (`stripProviderPrefix`), the atomic temp-and-rename write (`atomicWriteFileSync`), and
  the omp agent directory (`ompAgentDir`). Every earlier copy calls the helper.
- FR2: `PI_CODING_AGENT_DIR` already set in the shim's environment is honored: the omp child gets
  it, and the session symlink and the `--check` ledger lookup follow it. Without it the directory
  stays `~/.omp/agent`.
- FR3: When `~/.pi/agent/sessions` is a real directory, `--check` says how to give T3 Code the omp
  sessions: set `PI_CODING_AGENT_DIR` in the Pi provider's environment settings, or move the legacy
  directory aside and run `omp-t3 --setup-symlink`.
- FR4: `--check` drives the launcher over RPC and requires each contract promise T3 Code relies on:
  a `ready` frame, a non-empty `get_commands` answer in Pi's source enum, an accepted subagent
  subscription, a `get_state` answer with omp's settle-probe fields and the shim's
  `pendingMessageCount`, a non-empty `get_available_models` answer under 1 MiB, and a clean exit on
  stdin EOF. Each prints PASS or FAIL and names the promise.
- FR6: `OMPT3_ISSUES=0` stops the doctor from filing GitHub issues. The stderr banner and the
  in-thread notice stay.
- FR7: The doctor never blocks the frame thread. omp's version is fetched asynchronously once per
  session, a failed probe is not retried, and the state file is written only when the recorded
  versions change.
- FR8: A buffered `auto_compaction_start` whose end never arrives is dropped at the next
  `agent_start` and on an upstream abort, so it cannot pair with a later turn's end frame.
- FR9: `CommandBridge` clears its pending refresh timer when the pipeline stops.
- FR10: `get_available_models` echoes the caller's request id with its original JSON type, as
  `get_commands` already does.
- FR11: The subagent bridge does not parse frames it cannot handle. Every frame it consumes still
  reaches the same code.
- FR12: Comments in `src/` and `bin/` state the rule and the failure it prevents. They carry no
  spec numbers, review rounds, incident stories, or version anecdotes.
- FR13: Dead code goes: the stale `observeDownstream` return contract, the `tool` and `name`
  tool-name aliases omp never emits, the tautological overlay-path assertion, and the test that
  asserts private `Set` membership.
- FR14: A helper flag combined with other arguments is refused with a clear message instead of
  becoming a proxy launch.
- FR15: The policy smoke harness lives in `scripts/` as `npm run smoke:policy`, answers empty or
  invalid HTTP bodies with 400, and always stops its omp child.
- FR16: `defaultCachePath` honors `XDG_CACHE_HOME` like the shim's other cache paths.

## Out of scope, recorded

Consolidating the subagent registry into one structure, answering a cold model request from the
persisted catalog, parse-gating upstream frames, merging the passthrough test files, moving the
README changelog, forwarding `--offline`, cost-cap environment knobs (omp's cost-cap rejection
path is untested against settlement), and omp profiles.

## Acceptance Criteria

- SC1: `npm test` passes on Node 26, 22 and 20.
- SC2: `npm run check` passes on omp 19.4.9 with one PASS line per contract promise.
- SC3: An independent fresh session reviews the committed candidate and reports no P0 or P1.
