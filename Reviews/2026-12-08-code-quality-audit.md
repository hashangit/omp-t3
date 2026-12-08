# Code-quality audit — omp-t3 (2026-12-08)

Review-only audit of `src/*.js` (12 files), `bin/omp-t3`, `test/*`, `README.md`. All files read in
full. Line numbers were taken on branch `feat/upstream-drift-omp19-t3-0.1.15` while other agents
were editing `src/cli.js`, `bin/omp-t3`, `src/extension_compat.js`, `src/proxy.js`,
`src/settlement.js`; cite function names together with line numbers.

**Verification actually run:** read-only inspection only (`wc -l`, `grep`, `sed -n`, `cat
package.json`). No tests were executed: the task's ground rules restrict me to commands under a
"Verify" section that the brief did not include, and concurrent edits by other agents would make a
test run here meaningless. Every claim below cites quoted code; nothing was mutated except this
report.

---

## 1. Summary

| Category | Findings |
|---|---|
| Dead code | 5 |
| Duplication / drift | 7 |
| Over-engineering | 3 |
| Slop comments | 4 |
| Performance | 5 |
| Reliability | 10 |
| Docs | 1 |
| Test quality | 5 |

Ten highest-value fixes, one sentence each:

1. **F1** — Add a two-substring pre-gate before `SubagentBridge.handleDownstreamFrame`'s
   unconditional `JSON.parse`, which today parses every downstream line (including the
   highest-volume token deltas) only to answer `handled:false`.
2. **F2** — Stop `doctor.currentOmpVersion()` from running a synchronous `execFileSync(omp
   --version)` (4 s timeout) on the frame thread at the first clean settle, and stop re-running it
   on every settle once the probe has failed once.
3. **R1** — Make `CommandBridge.handleDownstreamFrame` parse before suppressing, so any downstream
   frame that merely *contains* the literal `"available_commands_update"` inside a string field is
   no longer swallowed whole.
4. **R3** — Extract the `'"type":"x"'` / `'"type": "x"'` dual-substring checks into one shared
   helper, which also fixes the one place the second variant was forgotten
   (`'"agentInvoked":false'`, settlement.js:240).
5. **P2/P3** — Share the request-id extraction regex and the provider-prefix strip loop between
   `src/proxy.js` and `src/model_catalog.js`, whose two copies already disagree on numeric ids.
6. **R2** — Echo numeric `get_available_models` ids with their original JSON type on the models
   path, the same bug class already fixed for `get_commands` in 1.3.0-3 (`String(reqId)` at
   model_catalog.js:231 still stringifies).
7. **R7** — Add a user-facing opt-out (e.g. `OMPT3_ISSUES=0`) for the doctor's `gh issue create`
   auto-filing, which today runs by default with no env/CLI switch (`issuesEnabled` is
   constructor-only and only tests pass `false`).
8. **S1** — Rewrite the ~50 spec/round-narration comment references ("Feature 002 FR4", "gate
   finding P2-1", "§5.3 post-P2-1", "final-check report's reproduction, verbatim") into
   why-comments that stand alone.
9. **C1** — Move the README's per-iteration changelog detail (incident narration, review-round
   results) into the existing `RELEASE_NOTES-*.md` files and keep a short summary per version.
10. **T1/T2** — Delete the tautological assertion at test/cli.test.js:188 and the private-state
    mutation-pin at test/subagent.test.js:978.

---

## 2. Findings table

| ID | File:line (function) | Category | Finding (evidence) | Proposed change | Behavior | ±lines |
|---|---|---|---|---|---|---|
| D1 | src/subagent.js:58 `isTerminalStatus` | dead code | Defined and never called anywhere (grep over `src`, `test`, `bin` hits only the definition); `terminalOutcome` (:65) supersedes it. | Delete the function. | none | −4 |
| D2 | src/cli.js:100 `parseArgs` | dead code | `const modeValue = argv[i + 1];` is assigned and never read. | Delete the line. | none | −1 |
| D3 | src/doctor.js:53 `constructor` | over-engineering | `this.issuesEnabled = options.issuesEnabled !== false;` — no production caller ever passes it; only tests disable it. The option invites the belief that issue filing is configurable when no user-facing switch exists (see R7). | Keep the field until R7 adds `OMPT3_ISSUES=0`; then wire the env var through it. | none | 0 |
| D4 | test/smoke-subagent-policy.js | dead code | 114-line manual harness requiring "a bundled T3 extension path, or the old compat cache"; not matched by `npm test` (`node --test test/*.test.js`), not referenced by README or scripts. | Delete, or wire as an opt-in script (`npm run smoke:policy`) with a README line. | none | −114 |
| D5 | src/doctor.js:100–107 `observeDownstream` | dead code / stale doc | Docblock promises: "Returns a synthesized agent_settled line if the watchdog fired" with `@returns {{ settle?: string }}` — the method always `return {}` (:126); delivery happens via `onSynth`. The proxy ignores the return. | Fix the docblock to `@returns {{}}` (kept for call symmetry) or drop the return entirely. | none | −2 |
| P1 | src/settlement.js (17 `includes`), src/proxy.js (7), src/commands.js (3), src/model_catalog.js (2) | duplication | The dual-variant type probe `line.includes('"type":"x"') || line.includes('"type": "x"')` is hand-copied ~29 times across four modules; each copy is a chance to forget a variant — and one did (R3). | New `src/frames.js` helper `frameHasType(line, type)` doing both probes; replace call sites. | none | −25 / +20 |
| P2 | src/proxy.js:133 vs src/model_catalog.js:258 | duplication | Identical fallback regex copied twice: `/"id"\s*:\s*("([^"]+)"|(\d+))/` — and the copies already drifted: proxy keeps `m[3]` as a string, model_catalog wraps it in `Number(...)`. | Extract `requestIdOf(line)` into `src/frames.js` with one agreed return type (string fallback; callers normalize). | none | −8 / +10 |
| P3 | src/proxy.js:151 vs src/model_catalog.js:84 | duplication | Same provider-prefix strip loop (`while (id.startsWith(prefix) && id.length > prefix.length) id = id.slice(prefix.length)`) in the `set_model` handler and `pruneModels`. | Extract `stripProviderPrefix(id, provider)` into `src/frames.js`. | none | −6 / +8 |
| P4 | src/cli.js:221–227, src/subagent_policy.js:90–96, src/extension_compat.js:255–258 | duplication | The atomic temp+rename write (pid+random `.tmp`, `writeFileSync`, `renameSync`, `finally rmSync`) is implemented three times. | Extract `atomicWriteFileSync(file, data)` into `src/frames.js` (or `src/fsutil.js`). | none | −12 / +15 |
| P5 | src/proxy.js:285, bin/omp-t3:202, src/symlink.js:20, src/extension_compat.js:69 | duplication | `~/.omp/agent` is reconstructed four times, twice as the full env value (`PI_CODING_AGENT_DIR: path.join(os.homedir(), '.omp', 'agent')` in both spawn sites). | One `ompAgentDir()` helper (cli.js), used by proxy, bin probe, symlink, extension_compat. | none | −4 / +6 |
| P6 | src/extension_compat.js:62–65 `defaultCachePath` | duplication / drift | Uses `path.join(os.homedir(), '.cache', 'omp-t3', …)` and ignores `XDG_CACHE_HOME`, while cli.js:178, model_catalog.js:9 and subagent_policy.js:85 all honor it. Same shim, two cache roots for users with XDG set. | Use the same `XDG_CACHE_HOME || ~/.cache` expression. | minor (cache path moves for XDG users; file re-written on next launch) | −1 / +1 |
| P7 | src/subagent.js:296–318 vs :828–848 (event path vs snapshot path) | duplication | The unattributable-child block (`registerObserved(id, null, …)` + `projectTerminalToOwner` + withhold/`refreshRequested`) and the name/model extraction (`nested.agent`/`resolvedModelIdentity`/`resolvedModel`/`lastIntent`/`recentOutput` typeof ladders) are near-copies in `handleSubagentFrame` and `mergeSnapshots`/`applySnapshot`. | Factor the observation-building and the typeof ladders into two private helpers used by both paths. | none | −30 / +25 |
| O1 | src/subagent.js (1075 lines) | over-engineering / structure | Six parallel collections (`subagentsByCall`, `taskCalls`, `openCalls`, `nonTaskCalls`, `adoptedCalls`, `childRegistry`) encode one trust rule; correctness is real (pinned by ~45 tests) but the invariant "ownership is registry-first, openCalls gates rendering, adoptedCalls blocks rule 3" is spread across 6 fields and ~8 methods. | Work order: collapse to a single `children` registry with derived views (`isOpen(callId)`, `isTaskCall(callId)` as Sets kept only where O(1) membership is needed). High regression risk; the test suite is the safety net. | none if done carefully | ~−150 |
| O2 | src/cli.js:95–110 `parseArgs` | over-engineering | Helper flags are only recognized when `argv.length === 1 || argv.length === 2`; `omp-t3 --check --json` silently becomes a proxy launch instead of an error. | Accept helper flags at any position but only when they are the sole flags, or error on unknown `--check` extras. | minor | ~±6 |
| O3 | src/subagent.js:211 `handleDownstreamFrame` | over-engineering | `parsed.toolName === 'task' || parsed.tool === 'task' || parsed.name === 'task'` — three field aliases with no recorded frame using more than one. | Verify against one live `tool_execution_start` from omp; keep the single real field plus a comment. | none | −1 |
| S1 | src/subagent.js:25, :34, :377, :394, :672; src/settlement.js:60, :100; src/proxy.js:70–76; src/cli.js:196–208; src/commands.js:99 | slop comment | ~50 comment sites narrate history and review rounds instead of the rule: "each class pinned by live incidents in the subagent-card era", "post-P2-1 trust rule", "gate finding P2-1: rule 3's … used to hijack", "the last-started-call fallback that minted the incident's phantom cards", "final-check report's reproduction, verbatim" (test/e2e.test.js:590), "live-verified against omp 18.12.3: an overlay … made the model quote that exact line" (cli.js:201). | Rewrite each to state the invariant and the failure it prevents, dropping round/finding numbers and verification anecdotes; keep one pointer to the spec where a fuller history exists. | none | −80 / +60 |
| S2 | bin/omp-t3:81, :136, :145 | slop comment | `// Feature 002 US8/FR2: …`, `// 4. Self-update channel (feature 002 US8) …`, `// 5. Extension deferral ledger (feature 002 FR12) …` — spec-ticket narration. | Drop the ticket numbers; keep the why ("T3's provider maintenance invokes `update --self` routinely"). | none | −6 / +3 |
| S3 | src/doctor.js:100–107 | slop comment | Stale contract in docblock (see D5) — documents a return path that no longer exists. | Same edit as D5. | none | −2 |
| S4 | src/cli.js:196–220 `subagentCapArgs` docblock | slop comment | 22-line block narrating a live verification session and OOM history ("OOM-killed long fan-out sessions", "live-verified against omp 18.12.3"). | Keep the contract sentences (plain integer, atomic write, degrade-not-die); cut the incident story to one line. | none | −12 / +4 |
| F1 | src/subagent.js:183–192 `handleDownstreamFrame` | performance | First statement is `JSON.parse(line)` on **every** downstream line — token deltas, diffs, usage — with a try/catch only to return `handled:false`. Every other module substring-gates first; this one parse dominates per-line cost on the hottest path (it runs after settlement/commands/doctor have already scanned the line). | Pre-gate: `if (!line.includes('"tool_execution_') && !line.includes('"subagent_')) return { handled:false };` before the parse (both are quoted-value substrings immune to space variance; the post-parse `parsed.type` checks are unchanged, so false positives are harmless). | none | +2 |
| F2 | src/doctor.js:72–86 `currentOmpVersion` (called from `noteSettled` :90) | performance / reliability | `execFileSync(this.ompPath, ['--version'], { timeout: 4000 })` runs synchronously on the downstream frame thread. In production `doctor.init(ompPath)` passes no version (proxy.js:302), so the **first** clean settle of every session blocks the pipeline up to 4 s; on persistent failure `this.ompVersion` stays null and the sync probe re-runs at **every** settle. | Kick off an async version fetch in `init()` (execFile callback caches the result); cache failures per-process (negative cache) so `noteSettled` never blocks. | none (timing) | ~±15 |
| F3 | src/model_catalog.js:131–144 `getModels` via `handleUpstreamFrame` :268 → `createModelResponse` :225 | performance | `execSync('"omp" models --json', { timeout: 8000, maxBuffer: 10MB })` is reachable from the upstream RPC handler whenever `cachedModels` is cold (prewarm lost the race or failed) — the whole proxy, both directions, blocks up to 8 s on T3's model request. `--check` legitimately needs sync; the proxy path does not. | In the proxy path, answer cold requests from persisted/builtin fallback immediately and let prewarm populate the cache; keep sync only for `--check`. | minor (first model request may briefly serve stale instead of blocking) | ~±10 |
| F4 | src/commands.js:53–75 `resolveSkillPath` | performance | Up to 4 synchronous `statSync` per skill entry on the downstream thread during catalog pushes/enrichment (78 commands / 27 skills per README ≈ 100+ stats worst case). | Acceptable frequency; optionally probe with `fs.existsSync` once per root or lazily on first `$name` use. | none | 0 |
| F5 | src/doctor.js:28–36 `saveState` | performance | `JSON.stringify(state, null, 2)` + sync write on **every** cleanly settled turn (`noteSettled`). | Write compact JSON and skip when the record is unchanged (`lastGood.at` compare). | none | −1 / +3 |
| R1 | src/commands.js:117–127, :129, :152 `handleDownstreamFrame` | reliability | `if (line.includes('"available_commands_update"')) { try { … } catch { /* still suppress the frame */ } return { handled:true }; }` — a frame whose *string content* mentions the literal (e.g. a tool result quoting the protocol) is suppressed even when it is not a catalog push; parse-failure paths still eat the frame. `:129 line.includes(this.pendingRefresh.reqId)` and `:152 '"command_output"'` share the class (the latter at least falls through on parse failure). | Parse first; suppress/cache only on confirmed `parsed.type`; pass everything else through. | minor (bug fix: quoted literals no longer swallowed) | ~±12 |
| R2 | src/model_catalog.js:231 `createModelResponse` | reliability | `id: String(reqId)` — numeric upstream ids get string ids back. The changelog fixed exactly this for `get_commands` ("echo the caller's request id with its original JSON type (numeric ids were previously stringified)", README 1.3.0-3), and the commands path preserves numbers (e2e.test.js:248 `assert.equal(resp.id, 5)`), so the models path is the leftover. T3 correlating by value would never match. | Preserve the parsed id's type (mirror the `get_commands` fix); verify T3's adapter accepts both before shipping. | minor (bug fix) | ±3 |
| R3 | src/settlement.js:240 `handleDownstreamFrame` | reliability / drift | `line.includes('"agentInvoked":false')` — the only type/field probe in the codebase without the space variant every sibling check carries (e.g. :312 `'"command":"get_state"' || '"command": "get_state"'`). A response serialized as `"agentInvoked": false` skips the local-command settle synthesis and the turn hangs until T3's probe. | Fixed automatically by P1's `frameHasType`/field helper; until then add the second variant. | minor (bug fix) | ±1 |
| R4 | src/settlement.js:15, :365–371 `handleDownstreamFrame` | reliability | `bufferedCompactionStart` is set on every `auto_compaction_start` and cleared only by the matching end; a start whose end never arrives (abort, dropped frame) stays buffered and pairs a **stale start line** with the next turn's `auto_compaction_end`, emitting a mismatched compaction card pair. | Clear the buffer on `agent_start` and in the upstream abort branch. | minor | +4 |
| R5 | src/proxy.js:100–104, src/settlement.js:167–171, :266–273 | reliability | Substring type tests on raw lines: `/"type":\s*"prompt"/.test(trimmed)` (disarm gate), `/"type":\s*"abort(_and_prompt)?"/` (abort branch), and the prompt_result fallback's `line.includes('"aborted"')` status inference can all match the literal inside a frame's *string fields* (tool output echoing JSON), spuriously disarming the post-abort window or flipping `lastPromptStatus`. | Gate on a cheap `JSON.parse` of the `type` field first (the `agent_start`/`agent_end` path at :224–238 already demonstrates the pattern) or accept and document the risk. | minor | ~±10 |
| R6 | src/commands.js:220–227 + src/proxy.js:245–249 `stop` | reliability | `pendingRefresh`'s 10 s timer is never cleared by `pipeline.stop()`; after stop it can fire `finish()` → `done(...)` → write to a closed stdout. Moot in the real process (`process.exit` follows immediately) but leaks in library/test use. | Add `CommandBridge.dispose()` clearing `_clearRefresh()`; call from `stop()`. | none | +4 |
| R7 | src/doctor.js:239–254 `fileIssue` | reliability | Auto-runs `gh auth status` then `gh issue create --repo hashangit/omp-t3` on the user's machine by default; no env/CLI opt-out exists (D3). README documents the behavior, so it is intentional — but a provider shim silently opening GitHub issues is the kind of thing users will want off (corporate `gh` hosts, private audits). | Add `OMPT3_ISSUES=0` (checked in `report()`); document one line in README "Contract drift watchdog". | minor (new opt-out) | +4 |
| R8 | src/proxy.js:283–285 `spawnAndProxy` | reliability | `childEnv = { ...process.env, PI_CODING_AGENT_DIR: path.join(os.homedir(), '.omp', 'agent') }` **clobbers** a user-provided `PI_CODING_AGENT_DIR`, while `resolveOmpPath` honors `OMP_PATH` — a relocated omp gets a mismatched agent dir, and the hard-coded `~/.omp/agent` is exactly what the task flags. The session-symlink scraper assumes `~/.omp`, so this may be deliberate. | Either honor a pre-set `PI_CODING_AGENT_DIR` or document at both spawn sites why it is forced (and share the helper from P5). | minor (if honored) | ±2 |
| R9 | src/doctor.js:76–84 `currentOmpVersion` | reliability | On probe failure `this.ompVersion = null` → the next settle retries the sync subprocess forever (merged into F2's fix). | Negative cache per process. | none | (with F2) |
| R10 | src/settlement.js:278–283 `handleDownstreamFrame` | reliability | prompt_result parse-failure fallback infers `status` from `line.includes('"aborted"')` / `'"completed"'` anywhere in the line — a malformed frame quoting those words marks the turn aborted/completed. | Same parse-gate as R5; on parse failure leave `lastPromptStatus` untouched. | minor | ±4 |
| C1 | README.md:205–277 (Changelog) | docs | Per-iteration changelog narrates incidents and review rounds ("live incident: 10 gatekeeper-panel subagents stuck as zombies after a Stop", "The `src/cli.js` fixes … lost in a worktree cleanup are re-landed", "Disarm seam proven end-to-end") and duplicates `RELEASE_NOTES-v1.5.0.md` / `RELEASE_NOTES-v1.5.2.md`, which already exist for exactly this. | Keep the Availability note + 2–3 bullet summary per version in README; move incident narration to RELEASE_NOTES (new file per version). | none | ~−50 |
| T1 | test/cli.test.js:188 | test quality | `assert.equal(subagentOverlayPath(2), path.join(path.dirname(subagentOverlayPath(2)), 'subagent-limits-2.yml'))` — expected value computed from the function under test; tautology. | Delete the line (`:189` `notEqual(2, 5)` already carries the real assertion). | none | −1 |
| T2 | test/subagent.test.js:978–984 | test quality | "adoption machinery is mutation-pinned (membership asserted directly)" asserts private `Set`s (`bridge.taskCalls.has(...)`) — couples tests to internals; the adjacent behavior tests already pin adoption outcomes. | Delete, or rewrite as behavior: a parentless follow-up resolves to the adopted call while a second unseen call steals nothing (already covered by the P2-1 tests). | none | −7 |
| T3 | test/usage.test.js, test/approval.test.js, test/parity.test.js | test quality | Three files pin byte-passthrough for disjoint frame kinds (`turn_end`+usage, `extension_ui_request/response`, `switch_session`/`fork`/`get_entries`). Same mechanism, three files. | Merge usage+approval into parity.test.js as two more cases; keep one file for "verbatim passthrough" pins. | none | ~−60 net |
| T4 | settlement.test.js vs e2e.test.js | test quality | Mirror/abort/hold-open scenarios are duplicated at tracker level and pipeline level (e.g. "mirror: abort during an active cycle synthesizes the terminal" vs e2e step 5). Layer duplication is defensible (unit vs integration) — but e2e adds no tracker behavior the unit tests miss except proxy wiring. | Keep both for now; when touching either file, drop the unit-level copies of scenarios the e2e already pins end-to-end. | none | 0 |
| T5 | test/commands.test.js, test/model_catalog.test.js | test quality | No test covers: pendingRefresh cleanup on stop (R6), numeric-id echo on the models path (R2), stale buffered compaction start (R4). Add one test each when the fixes land. | See IDs. | none | +30 |

### Intentional — keep

- **GitHub issue auto-filing itself** (doctor.js): documented in README ("files a rate-limited issue
  on GitHub with sanitized diagnostics"), 24 h/signature ledger, sanitized payload, fallback to a
  prefilled URL when `gh` is absent. Keep the behavior; add the opt-out (R7).
- **Hardcoded two-model builtin fallback** (model_catalog.js:176–179): README documents it as "the
  absolute last resort on first run"; persisted-catalog fallback comes first. Keep; refresh the two
  entries occasionally.
- **`execSync('which omp')` in `resolveOmpPath`** (cli.js:247) and `execFileSync` in `--check`:
  launch-time/diagnostic-time only, before any frame flows; not hot. Keep.
- **Substring pre-gate + confirm-parse pattern** used by settlement/commands/model_catalog: correct
  design for a byte-passthrough bridge. The one deviation is F1.
- **`OMPT3_MAX_SUBAGENTS` overlay + policy args on every launch path** (cli.js:147–159): documented
  in README ("Model restrictions are independent of delegation routing"); tests pin it. Keep.
- **Registry-only adoption and provenance-scoped abort window** (subagent.js): semantics are
  justified by README 1.4.0-3 and pinned by e2e (`disarm seam`) — keep the behavior, clean only the
  comments (S1).
- **`notices.js` "verified against T3 0.1.2's bundled Pi adapter"**: evidence-bearing for a frame
  shape no schema pins; keep, trimmed.
- **`junction` symlink type** (symlink.js:56): ignored on non-Windows, correct on Windows. Keep.
- **updater.js `options.spawn` / `npmGlobalRoot` injection seams**: test-only, documented in the
  docblock. Keep.

---

## 3. Safe now (no behavior change, patch-release sized)

- D1, D2, D5/S3 — delete dead function/variable, fix stale docblock (~7 lines removed).
- P1, P2, P3, P4, P5, P7 — extract shared helpers (`src/frames.js`), replace call sites. Pure
  refactor; the existing suite (202 tests per RELEASE_NOTES) covers every call site.
- F1 — the two-substring pre-gate in `SubagentBridge.handleDownstreamFrame` (+2 lines). Every frame
  the bridge handles contains `'"tool_execution_'` or `'"subagent_'` as a quoted value, so the gate
  cannot skip real work; the post-parse `parsed.type` checks remain authoritative.
- F2/R9 — async prewarm + negative cache for the omp version probe (timing-only change).
- R6 — `CommandBridge.dispose()` from `pipeline.stop()` (no observable change in production).
- S1–S4 — comment rewrites.
- T1, T2 — delete the tautology and the mutation-pin.
- F4 — leave as is (documented judgment), or switch `statSync` → `existsSync` (no behavior change).

Do **not** batch these with R1–R3: those change behavior and deserve their own review.

---

## 4. Needs a work order (behavior or structure changes)

| Work order | Risk to test |
|---|---|
| **R1** parse-before-suppress in `CommandBridge` | Property: a `message_update` frame whose text contains `"available_commands_update"` reaches T3; a real catalog push is still cached+suppressed. Test with a synthetic quoting frame. |
| **R2** numeric-id echo on models path | First confirm T3's Pi adapter matches numeric response ids by value (it does for `get_commands` per the 1.3.0-3 fix); then pin with a numeric-id model request in e2e. |
| **R3/R5/R10** parse-gated type/field matching | Biggest regression surface: settlement owns every terminal. Keep the space-variant behavior identical via the shared helper; rerun settlement.test.js + e2e.test.js + parity.test.js; add the `"agentInvoked": false` (spaced) case. |
| **R4** stale compaction-buffer invalidation | Pin: start-without-end, then abort, then next turn's end produces exactly one translated pair (no stale pairing). |
| **R7** issue-filing opt-out env | Trivial; test the env var gates `fileIssue` while stderr banner still prints. |
| **R8** honor or document forced `PI_CODING_AGENT_DIR` | Decide intent first (usage scraper assumes `~/.omp`); if honored, test that a pre-set env survives into the child env. |
| **F3** async cold-start model discovery | Risk: T3 expects a prompt model response to its `get_available_models` request; verify the stale/immediate answer keeps `data.models` + top-level `models` and that the next request serves the warmed cache. Live-probe with T3's discovery path (`--mode rpc --no-session`). |
| **O1** subagent.js registry consolidation | Highest risk in this audit. Gate on the full subagent+e2e suites (≈50 tests pin attribution, sweep, window, snapshots). Consider landing only after R1–R5 stabilize. |
| **O2** helper-flag position parsing | Minor UX; ensure `--check` with extra args errors loudly instead of proxying. |
| **O3** single tool-name field | Verify one live omp `tool_execution_start` payload before narrowing. |
| **D4** delete or wire smoke harness | Decide if the manual probe still has value; if kept, document invocation. |
| **C1** README changelog relocation | Docs-only; keep the anchor links in older reviews/specs working. |

---

## 5. Proposed target layout of src/ after cleanup

No module merges; the current split (one concern per module, mirroring the proxy's pipeline order)
is sound. One small addition, one slim-down:

```text
src/
  frames.js        NEW ~50 lines: frameHasType(line, type), requestIdOf(line),
                   stripProviderPrefix(id, provider), atomicWriteFileSync(file, data)
  cli.js           298 → ~290 (D2, S4; uses atomicWriteFileSync)
  proxy.js         342 → ~335 (uses frameHasType/requestIdOf/stripProviderPrefix; P5 helper)
  settlement.js    427 → ~400 (frameHasType everywhere; R4/R5/R10 gates)
  commands.js      277 → ~265 (frameHasType; R1 parse-before-suppress; dispose())
  model_catalog.js 276 → ~265 (requestIdOf/stripProviderPrefix; F3 async path)
  subagent.js      1075 → ~900 (S1 comment rewrite; P7 factoring; O1 later, separately)
  doctor.js        255 → ~250 (F2 prewarm, R7 opt-out, D5 doc)
  notices.js        96 (unchanged)
  symlink.js        61 → ~58 (P5 helper)
  subagent_policy.js 100 → ~95 (atomicWriteFileSync)
  extension_compat.js 257 → ~250 (atomicWriteFileSync; P6 XDG)
bin/omp-t3         278 → ~270 (P5 helper; S2 comments)
```

`subagent.js` stays one module: its complexity is intrinsic (one trust rule with abort-window and
snapshot interactions), and splitting renderer from registry would add indirection without removing
state. If O1 ever lands, split `abort-window` logic into `src/abort_window.js` as the single
candidate seam.

---

## 6. Test-suite findings (delete / merge / strengthen)

| Action | Test | Reason |
|---|---|---|
| Delete one line | cli.test.js:188 (`subagentOverlayPath(2)` join-tautology) | Expected value derives from the function under test; asserts nothing. |
| Delete | subagent.test.js:978–984 (mutation-pin) | Asserts private `Set` membership; the behavior it protects (adopted ids never capture parentless frames) is already pinned by the two P2-1 tests above it. |
| Merge | usage.test.js + approval.test.js → parity.test.js | Three files pin the same byte-passthrough mechanism for different frame kinds; one file, five cases. |
| Keep (no action) | settlement.test.js mirror suite vs e2e mirror suite | Defensible unit/integration layering; revisit only when editing either file (T4). |
| Strengthen | commands.test.js | Add: dispose() clears the refresh timer (R6); a downstream frame quoting `"available_commands_update"` inside a text field still passes through (R1). |
| Strengthen | model_catalog.test.js | Add: numeric upstream id echoed as number on the models path (R2). |
| Strengthen | settlement.test.js | Add: `"agentInvoked": false` (spaced) still settles local commands (R3); stale buffered compaction start invalidated by abort/new turn (R4). |
| Strengthen | e2e or unit | After F1: a pure token-delta line is not JSON.parsed by the bridge (spy or cost assertion is overkill — instead assert the pre-gate types list covers every handled frame type). |
| Document or delete | smoke-subagent-policy.js | Not in `npm test`, needs a real T3 extension path; either give it an npm script + README line or remove it (D4). |

---

### Method note

Counts in §1 sum the table rows per category (35 rows; S3 counted with slop comments, R8/R9 kept
distinct from F2). Every "evidence" quote is verbatim from the working tree at read time; where
other agents' concurrent edits may have shifted lines, the function name in the ID column is the
stable locator.
