# v1.8.0

Thread titles and branch names work again, `--check` can no longer pass while
a launch shape is broken, omp shuts down with its T3 Code session, and a
no-op `/compact` no longer fails the turn.

**Compatibility**: base version drop tracking `@earendil-works/pi-coding-agent`
**1.8.0**, the release T3 Code 0.1.15 compares `--version` against. Verified
against **omp 19.4.9** (live, through `bin/omp-t3`) and **T3 Code 0.1.15**
(its bundled Pi driver: launch arguments, RPC requests, event and dialog
handling). No T3 Code UI run was performed. Requires Node 20 or newer; the
deferral line of `--check` needs Node 22.13 or newer.

## T3 Code text generation works again (`--no-tools`)

T3 Code 0.1.15 starts thread-title and branch-name generation as
`omp-t3 --mode rpc --no-session --offline --no-extensions --no-tools`.
omp 19.2.0 made `--no-tools` a restricted session that cannot load
extensions. The shim still appended its model-policy extension to that
launch, so omp exited with code 2 before `ready` and every text-generation
run failed (issue #9), while `omp-t3 --check` reported success.

A `--no-tools` launch now gets no policy extension, no tool list and no
prompt appendix, and skips the readiness probe. An explicit `--tools` list
that names `task` together with `--no-tools` is refused while the model
policy is active (exit 1), because omp cannot load the extension that guards
native `task`. With both policy variables empty the combination passes
through unchanged.

## `--check` starts T3 Code's launch shapes

The diagnostic now spawns the launcher with both argument sets T3 Code uses,
the default chat launch and the tool-less text-generation launch, and
requires omp's `ready` frame from each. A shape that exits early, prints an
error, or does not answer within 20 seconds prints
`[FAIL] Launch shape "<args>": <reason>` and makes `--check` exit 1.

## omp shuts down with its T3 Code session

When T3 Code closes its side of the pipe, the shim closes omp's stdin and omp
exits. Before, the shim and omp, including any bash jobs it ran, stayed alive
until something killed them.

## A skipped `/compact` completes the card

Current omp releases wrap a manual `/compact` in `manual_compaction_start`
and `manual_compaction_end` frames. The shim consumes both and never forwards
them. When omp reports the compaction as skipped ("Nothing to compact
(session too small)"), the compaction card completes with that reason as its
summary. Before, T3 Code 0.1.15 marked the whole turn failed with a provider
error. On omp releases without these frames the behavior is unchanged.

## Other fixes

- `node:sqlite` loads only for the `--check` deferral check. On 1.5.2 every
  command crashed on Node 20 and every proxy launch printed an
  `ExperimentalWarning` on Node 22.
- The deferral check reads the newest `extension_startup:v<N>:` row. omp
  writes v3 today; 1.5.2 read v1 only and reported "no ledger row yet" on
  every current omp.
- The default tool list leaves out `ask`. Since omp 19.1.0 the tool sends one
  HTML form over RPC, and T3 Code's Pi adapter neither shows nor answers that
  request, so a call waited for a dialog that never appeared. The delegation
  appendix tells the model to ask in plain text. An explicit `--tools` list
  that names `ask` restores it.
- A frame is consumed as a catalog push only when its parsed `type` says so.
  Streamed text that merely contained `"available_commands_update"` was
  swallowed.
- The local-command settle accepts `"agentInvoked": false` with a space, like
  every other probe.
- Launcher tests signal a process group only while their launcher is still
  running; a recycled process-group id made one test fail with `EPERM` about
  one run in three.
- `engines.node` is corrected from `>=18.0.0` to `>=20.0.0`.
- `--no-tools=true` is treated like `--no-tools`.
- omp's manual-compaction frames are consumed only when their parsed `type` says so, like catalog pushes.
- `--check` reports an unreadable deferral ledger row as unreadable, instead of claiming omp loads the extension eagerly.

## Verification

- `npm test`: 224 of 224 pass on Node 26.14.0 and on Node 22.15.0; on Node
  20.20.2, 219 pass, 5 skip, 0 fail (the five ledger fixtures need
  `node:sqlite`).
- `./bin/omp-t3 --check` on omp 19.4.9: exit 0. `[PASS] Extension deferral:
  deferred startup active`, and both
  `[PASS] Launch shape "--mode rpc --no-session --offline --no-extensions --no-tools"`
  and `[PASS] Launch shape "--mode rpc --no-session"`. One WARN: the session
  symlink, because `~/.pi/agent/sessions` is a real directory on the test
  machine.
- `./bin/omp-t3 --mode rpc --no-session --offline --no-extensions --no-tools`
  with stdin at EOF prints `ready` and exits 0. On 1.5.2 the same command
  exits 2.
- `timeout 15 ./bin/omp-t3 --mode rpc --no-session` with stdin at EOF exits
  0. On 1.5.2 the shim was still running after 25 seconds.
- `./bin/omp-t3 --mode rpc --no-session --no-extensions --no-tools --tools read,task`
  exits 1 with `[omp-t3] Launch refused: --no-tools cannot enforce the
  subagent model policy`. With `OMPT3_SUBAGENT_ALLOWED_MODELS=''` and
  `OMPT3_SUBAGENT_DISALLOWED_MODELS=''` the same command reaches `ready`.
- No omp process is left running after these probes.
- `bin/omp-t3 --version` prints `1.5.2` and
  `omp-t3 1.5.2 (Pi-compatible shim)` at the content seal on Node 26.14.0,
  22.15.0 and 20.20.2, with empty stderr. The 1.8.0 bump lands in the release
  commit.
- `npm view omp-t3@1.8.0 version` returns E404: the version is untaken.
- Independent fresh-session reviews of the candidate: R1 (code, red team,
  security) and R2 (work-order truth, release readiness, documentation) each
  report PASS with 0 P0 and 0 P1; receipts in `Reviews/`. The gatekeeper skill
  package is not in this checkout, so these are not router-issued receipts.

## Known residuals

- The "timed out" branch of the `--check` launch-shape step is implemented
  but has no test; a fake omp that hangs would make the test take 40 seconds.
- T3 Code 0.1.15 reads the sessions directory from `PI_CODING_AGENT_SESSION_DIR`
  or `PI_CODING_AGENT_DIR`. The symlink stays the documented route in this
  release.
- `Formula/omp-t3.rb` still targets the 1.5.2 tarball, and npm's `latest`
  dist-tag points at 1.5.0 while 1.5.2 is tagged `beta`. Both are owner steps
  after publishing.

## Release commit

The version bump and the README changelog entry are held for the release
commit, as in earlier releases. Entry for the README changelog:

```markdown
### 1.8.0

- **Track upstream Pi release 1.8.0.** Base version 1.8.0, the release T3 Code 0.1.15 compares `--version` against. Verified against omp 19.4.9 and T3 Code 0.1.15.
- **T3 Code text generation works again.** `--no-tools` launches (thread titles, branch names) add no policy extension, tool list, or prompt appendix; 1.5.2 exited with code 2 on omp 19.2.0+ (issue #9).
- **`--check` starts T3 Code's launch shapes** and fails when one does not reach `ready`.
- **omp shuts down with its T3 Code session** (stdin EOF is propagated).
- **A skipped `/compact` completes the card** instead of failing the turn.
- **`ask` is not in the default tool list**: omp's HTML form cannot be shown by T3 Code 0.1.15.
- **Node:** `node:sqlite` loads lazily, the deferral check reads omp's newest ledger row, `engines.node` is `>=20`.
```
