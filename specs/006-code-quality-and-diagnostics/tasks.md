# Code quality and diagnostics work order

Base: `7df17ef` (1.8.0 candidate after reviews R1 to R3).

- [ ] T1 `src/frames.js` provides `frameHas`, `requestIdOf`, `stripProviderPrefix`, `atomicWriteFileSync` and `ompAgentDir`; the earlier copies call them (FR1).
  verify: `node --test test/frames.test.js`; `grep` finds no second copy of the prefix-strip loop or the id regex outside `src/frames.js`.
- [ ] T2 An inherited `PI_CODING_AGENT_DIR` reaches the omp child, the session symlink and the ledger lookup (FR2).
  verify: `node --test test/launcher.test.js` covers a preset and an unset variable; `./bin/omp-t3 --check` prints the ledger line for the effective directory.
- [ ] T3 `--check` states the remedy for a real `~/.pi/agent/sessions` directory (FR3).
  verify: `./bin/omp-t3 --check` on this machine prints the WARN with the `PI_CODING_AGENT_DIR` remedy.
- [ ] T4 `--check` runs the RPC contract probes and prints one line per promise (FR4).
  verify: `./bin/omp-t3 --check` prints six `[PASS] Contract` lines; `node --test test/contract_probe.test.js` covers a fake launcher that answers and one that does not.
- [ ] T5 `OMPT3_ISSUES=0` stops issue filing and keeps the banner and notice (FR6).
  verify: `node --test test/doctor.test.js`.
- [ ] T6 The doctor fetches omp's version without blocking and writes state only on change (FR7).
  verify: `node --test test/doctor.test.js`; no `execFileSync` on the settle path.
- [ ] T7 A stale buffered compaction start is dropped (FR8).
  verify: `node --test test/settlement.test.js`.
- [ ] T8 `CommandBridge.dispose()` clears the refresh timer and `stop()` calls it (FR9).
  verify: `node --test test/commands.test.js test/parity.test.js`.
- [ ] T9 `get_available_models` echoes numeric ids as numbers (FR10).
  verify: `node --test test/model_catalog.test.js`.
- [ ] T10 The subagent bridge skips frames it cannot handle, with no change for handled frames (FR11).
  verify: `node --test test/subagent.test.js test/e2e.test.js`, including one sample per consumed frame type.
- [ ] T11 Comments in `src/` and `bin/` carry no spec numbers, round numbers or version anecdotes (FR12).
  verify: `grep -nE "feature 00|FR[0-9]+|US[0-9]+|P[0-9]-[0-9]|verified (live )?(against|on) omp" src bin` returns nothing.
- [ ] T12 Dead code removed (FR13).
  verify: `grep` finds no `parsed.tool ===`, `parsed.name ===`, or `isTerminalStatus`; `node --test test/cli.test.js` no longer contains the overlay-path tautology.
- [ ] T13 A helper flag combined with other arguments is refused (FR14).
  verify: `node --test test/cli.test.js` covers a lone helper flag and one combined with other arguments.
- [ ] T14 The smoke harness runs from `scripts/` and is outside test discovery (FR15).
  verify: `ls test` shows no smoke file, `node --check scripts/smoke-subagent-policy.js` passes, `package.json` has a `smoke:policy` script, and the body parse is guarded.
- [ ] T15 `defaultCachePath` honors `XDG_CACHE_HOME` (FR16).
  verify: `node --test test/extension_compat.test.js`.
- [ ] T16 README.md and `--help` describe FR2, FR3, FR4 and FR6.
  verify: README.md sections "Verify your environment" and "Contract drift watchdog"; `./bin/omp-t3 --help`.
- [ ] T17 Full suite and diagnostic pass (SC1, SC2).
  verify: `npm test` on Node 26, 22 and 20; `npm run check`.
- [ ] T18 Independent fresh-session review of the committed candidate (SC3).
  verify: review receipts in `Reviews/` seal the candidate commit.
