# omp-t3 UX & Features Review — 2026-12-08

Research input for the next release planning round. Baseline: omp-t3 1.5.2 at `4a4ad46`,
branch `feat/upstream-drift-omp19-t3-0.1.15` (spec 005 present, **unimplemented** — only the
spec/tasks files exist, `git status` shows them untracked [verified]). Upstream targets:
T3 Code 0.1.15, omp 19.4.9, Pi base 1.8.0.

**Method.** Every claim below is tagged `[verified]` (source read in this repo, live command run
today, or the supervisor's verified upstream fact list) or `[assumption]`. This report changes no
source, test, or documentation file. Read-only commands run during research are listed in
Appendix A; `npm test` was NOT run (no code changed).

**Effort scale:** S ≤ 1 day · M = 2–5 days · L > 1 week (one developer, this repo's conventions:
zero deps, frame pins in the same PR per planning_docs §7.2).

---

## 1. Summary — the five highest-value recommendations

**R1 — Make T3's usage dashboard work without symlink luck.** The dashboard's directory
resolution in T3 0.1.15 is `PI_CODING_AGENT_SESSION_DIR` → `PI_CODING_AGENT_DIR/sessions` →
`~/.pi/agent/sessions` [verified: supervisor fact list]. The shim's fix for this has been a
symlink, but the symlink **silently no-ops when `~/.pi/agent/sessions` already exists as a real
directory** [verified: src/symlink.js check-and-skip logic] — and that is exactly the state on
this machine today (`~/.pi/agent/sessions` is a real directory, last touched June; omp writes
`~/.omp/agent/sessions`, last touched today) [verified: `ls -ld`, Appendix A]. So the flagship
"historical token metrics" feature silently reads a stale tree for anyone who ever ran stock Pi.
The env vars give a symlink-free fix that T3 0.1.15 already supports; the work is guidance
(`--check` detection with exact remediation text, README), plus de-hardcoding
`PI_CODING_AGENT_DIR` so a user-provided value survives [verified: src/proxy.js overrides it
unconditionally]. Small, zero wire risk, directly user-visible.

**R2 — Give `ask` an honest exit, and a real dialog when the payload allows it.** omp ≥ 19.1's
ask tool sends `extension_ui_request {method:"form", html, timeout}`; T3 0.1.15 logs
"Ignoring pi extension UI update" for every unknown method and never answers [verified:
supervisor fact list], so an ask leaves the turn waiting forever. Spec 005 FR8 already specifies
fail-fast; the upgrade beyond it is to translate the form into the dialog methods T3 *does*
handle — `select`, `confirm`, `input` [verified: supervisor fact list] — but only if omp's form
payload is machine-readable (source inspection, OQ1). If the payload is raw HTML only, parsing
HTML is fragile and stays out of scope (§F); fail-fast from 005 is then the final answer. High
value: today any skill/extension that calls ask dead-ends a turn.

**R3 — Harden settlement for omp 19.4.x's queue and per-prompt `prompt_result` semantics.** omp
now queues prompts while busy (19.4.1+) and emits **per-prompt** `prompt_result` on abort, queue
removal, and cost-cap rejection (19.4.8+) [verified: supervisor fact list]. The tracker keeps a
single `lastPromptStatus` slot [verified: src/settlement.js] — with two prompts in flight, an
abort flag or status from one can be projected onto the other's settle, and the doctor's
watchdog keys on exactly one settlement announcement. No live incident is on record yet; this is
pre-hardening against semantics the shim now sits on top of. Medium effort, correctness-critical.

**R4 — Make interrupted work visible (omp 19.4.9 moved interrupt to background).** Since
19.4.9, interrupting a running bash/eval backgrounds it instead of cancelling [verified:
supervisor fact list]. Through the shim this means: Stop → omp session unsettled →
`hasPendingAsyncWork` true → the run holds open with only a generic "pending background work"
notice [verified: src/notices.js hold text; omp exposes jobs only as a boolean]. Users see
"Stop did nothing." The fix is honest signaling (naming the backgrounded-job state at abort
time) plus background-job awareness if omp's RPC exposes job control (OQ5); cancellation
propagation where the surface allows it. Medium effort; directly addresses the most confusing
post-Stop state.

**R5 — Turn `--check` into a contract-drift pre-flight (upgrade diagnostics).** 005 FR3 already
adds T3's launch shapes to `--check`; the step change is to also probe the **live RPC dialect**
the shim translates: settle promise (`prompt_result{sessionSettled:true}` → `session_settled`),
command catalog push, `set_subagent_subscription` acceptance, ready-frame contract keys
(`supportedProtocolVersions`, `maxFrameBytes`), and the ask method shape. Today drift is
discovered mid-chat (watchdog + stderr banner + auto-issue [verified: src/doctor.js]); after an
omp upgrade, a red `--check` with the drifting probe named is a far cheaper diagnosis than a
hung turn. This is the highest-leverage maintainability item and compounds with R7's version
advisory work.

---

## 2. Proposal table

| ID | Title | User problem | Proposed UX | Mechanism (frames / RPC / flags / env / files) | Depends on | Effort | Risk | Verification |
|---|---|---|---|---|---|---|---|---|
| R1 | Usage dashboard via env, symlink demoted | Usage/token history silently stale whenever `~/.pi/agent/sessions` pre-exists as a real dir [verified live] | `--check` PASS/FAIL line with exact remediation ("set `PI_CODING_AGENT_DIR` in the Pi provider's Environment settings, or remove the stale dir and re-run `--setup-symlink`"); README updated | No wire change. `src/symlink.js` gains a resolver mirroring T3's order (env → symlink → real-dir warning); `bin/omp-t3 --check` prints it; `src/proxy.js` stops overriding an inherited `PI_CODING_AGENT_DIR` | T3 0.1.15 resolver [verified] | S | Low — guidance + one env passthrough guard | `node --test test/cli.test.js`; live: break/fix the link and re-run `./bin/omp-t3 --check` (OQ8 for the Settings-UI question) |
| R2 | `ask` → T3 dialogs (conditional), fail-fast baseline | omp ≥ 19.1 `ask` sends `{method:"form"}`; T3 ignores unknown methods → turn hangs [verified] | Baseline (005 FR8): ask never hangs. Upgrade: form payloads that carry structured choices render as T3 `select`/`confirm`/`input`; timeout honored | Translate `extension_ui_request` method `form` → handled method, map the reply back into `extension_ui_response`; needs omp's form payload schema (OQ1). If HTML-only: keep 005 fail-fast, no translation | omp ≥ 19.1 form shape; T3 0.1.15 dialog methods [verified] | S for fail-fast (005), M for translation | Med for translation (dialog contract mismatch) — gate on OQ1 evidence | 005 T8 pins; translation adds a pin: fake omp emits form → shim emits translated dialog → reply mapped to `extension_ui_response` |
| R3 | Per-prompt settlement hardening (omp 19.4.x) | Queued prompts + per-prompt `prompt_result` (19.4.1/19.4.8) can cross-wire status/abort flags in the single-slot tracker [verified: src/settlement.js] | Invisible when correct; no wrong `aborted:true` settles, no double settles under queueing | Track prompt lifecycle per prompt (correlation id if `prompt_result` carries one — OQ4); watchdog per settlement announcement; pins for abort-of-queued, queue-removal, cost-cap paths | omp 19.4.8+ [verified]; T3 unchanged | M | Med — touches the settle path; feature-flag not possible (wire behavior) | New settlement pins; live capture during next verified release run (OQ4) |
| R4 | Interrupted-work visibility (19.4.9 background-on-interrupt) | Stop now backgrounds bash/eval [verified]; run holds open with only a generic notice; looks like Stop failed | On abort, a notice naming the backgrounded-job state ("interrupted command moved to background; run stays open until it drains"); job identity if omp exposes it (OQ5) | Extension of the existing abort path: notices.js hold-open text + optionally omp job-cancel RPC forwarded as an injected frame when T3 aborts (only if omp exposes job control) | omp 19.4.9 [verified] | M | Low-med — notices are advisory-only by design (never affect settlement timing) | notices pins; live Stop-during-sleep capture in the release run (no model call needed for the notice-unit pins) |
| R5 | `--check` RPC contract probes | Drift found mid-chat after upgrades; `--check` covers binary/discovery/symlink only [verified: bin/omp-t3 check flow] | Each probe prints PASS/FAIL with the contract promise it tests; FAIL names the exact broken promise (feeds the doctor's rollback banner) | Spawn one short-lived RPC omp (`--mode rpc --no-session --offline` — flag accepted by omp ≥ 18.20.1 [verified]): assert ready keys, command push, subagent subscription ack, settle promise shape | omp 19.4.9; complements 005 FR3 | M | Low — diagnostic-only, no launch-path change | `./bin/omp-t3 --check` green on omp 19.4.9; a fake omp that breaks one probe turns its line FAIL (launcher-test style, mirrors 005 T2) |
| R6 | Aliases & subcommands in the slash menu | omp catalog `aliases`/`subcommands` are dropped by the projection [verified: src/commands.js translate()] | Either flatten (`/name` plus one entry per alias) or fold into `description` ("aliases: a, b") — pick after checking T3's menu dedupe | `src/commands.js translate()` only; `get_commands` response shape unchanged | T3 menu rendering (0.1.x) [verified behavior: menus render from the list] | S | Low — menu clutter is the failure mode; flatten may collide with T3-side name dedupe | commands pins: alias entry projected, name collisions handled |
| R7 | Update freshness + version-advisory runbook | T3 0.1.15 warns when `--version` line 1 < npm latest of pi-coding-agent (1.8.0 today) [verified]; nothing tells a user a newer shim exists | `omp-t3 update` (no-op) optionally prints "newer available: X → Y, run …" (network optional, hard timeout, skip silently offline); release runbook step: base = npm latest pi-coding-agent at publish | `src/updater.js`: bounded `npm view omp-t3 version` + `npm view @earendil-works/pi-coding-agent version`; no auto-mutation (no-op contract preserved) | npm registry reachable (optional) | S | Low — advisory text only; never blocks | updater pins with fake spawn; manual: offline run prints no error |
| R8 | Cost guardrails (`--max-cost` / `--warn-cost`) | No per-session cost ceiling on T3-driven omp runs [verified: shim passes no such flag] | Opt-in `OMPT3_MAX_COST=<usd>` / `OMPT3_WARN_COST=<usd>` env → shim appends omp's native flags to every launch; invalid values warned+ignored (mirror `OMPT3_MAX_SUBAGENTS` pattern) | `src/cli.js` argv append + `--help`/README env table; omp 19.x native enforcement [verified: flags exist] | omp 19.x CLI [verified] | S | Low — opt-in, off by default | cli pins (flag injection, invalid value ignored); live: `./bin/omp-t3 --mode rpc --no-session` argv assertion |
| R9 | De-hardcode `PI_CODING_AGENT_DIR`, pass `--profile` through | Agent dir forced to `~/.omp/agent` on every launch, overriding inherited env; omp 19.x profiles unusable through the shim [verified: src/proxy.js, bin/omp-t3 probe env] | Respect an inherited `PI_CODING_AGENT_DIR`; forward `--profile <p>` untouched; derive symlink/guidance paths from the effective dir | `src/proxy.js` childEnv: set only when unset; `src/symlink.js` resolves target from env/profile (profile→dir mapping needs OQ7) | omp 19.x `--profile` [verified: flag exists]; mapping unverified (OQ7) | S–M | Med — silent wrong-dir risk if profile→dir mapping guessed; gate on OQ7 | cli/proxy pins for env passthrough; live launch with `--profile` asserts omp uses the profiled dir (OQ7) |
| R10 | `setWidget` subagent-async channel (conditional) | T3 0.1.15 renders an async-subagent widget fed by `setWidget` lines prefixed `PI_SUBAGENT_ASYNC_JSON:` [verified]; bridge cards can't use it today | If the schema tolerates foreign entries: surface live native-task/delegate child state in T3's widget surface | `extension_ui_request {method:"setWidget", widgetKey:"subagent-async", …}` emitted from `src/subagent.js` state — only after OQ2 proves the parser schema and non-interference with T3's own delegate rows | T3 0.1.15 [verified method]; schema unverified (OQ2) | M–L | High if attempted blind — could corrupt T3's own async-subagent tray; must not ship without OQ2 | OQ2 extraction first; then a wire pin + visual check in a real T3 session |
| R11 | Chunked-frame catalog passthrough (conditional retire) | Catalog pruning exists because omp's raw `get_available_models` exceeds the 1 MB frame [verified]; omp's ready frame now advertises `maxReassembledFrameBytes` 64 MB [verified] | If T3 0.1.15 reassembles chunked frames (OQ3): optional passthrough mode for the raw catalog; pruning becomes fallback, not core | Bypass `ModelCatalogManager` interception when both sides advertise protocol ≥ 2 / reassembly; keep prune+persist as fallback | omp ready frame [verified]; T3 reassembly unverified (OQ3) | M | Med — a wrong assumption re-breaks discovery; strictly gated on OQ3 | OQ3 extraction; then >1 MB round-trip pin through the pipeline |
| R12 | Ready-frame contract keys in the doctor | The shim never records the negotiated protocol surface; drift in `supportedProtocolVersions`/`maxFrameBytes` would be invisible [verified: doctor records only versions] | Doctor's `lastGood` gains the ready-frame contract keys; a stderr/notice drift report when they change | `src/doctor.js`: capture keys from the downstream `ready` frame, persist in contract-state.json, compare per session | none (repo-only) | S | Low | doctor pins: changed key → report, stable signature format |
| R13 | Retire the stale `--offline` drop | `cli.js` drops T3's `--offline` citing omp 18.x rejecting it; omp has accepted it since 18.20.1 [verified both] | Forward `--offline` byte-identically like every other flag; delete the special case + stale comment | `src/cli.js`: remove the `--offline` branch; keep behavior identical otherwise | omp ≥ 18.20.1 [verified]; live ready-check (OQ5-flag test below) | S | Low-med — one live check that `--offline` launches reach ready on 19.4.9 before merging | `./bin/omp-t3 --mode rpc --no-session --offline </dev/null` reaches ready; cli pin flips to passthrough |
| R14 | Node floor & packaging hygiene | `engines.node >=18` overstates support: `node:sqlite` needs ≥ 22.13 [verified: error text in src/extension_compat.js] and until 005 FR4 lands the require was top-level, crashing every subcommand on older Node. **Concurrent-edit note:** the lazy load is already landing in this checkout (a parallel agent modified `src/extension_compat.js` while this report was written — re-verified today: the require is now inside a try at line 122), so the code half of FR4 is in flight | Land 005 FR4's test matrix (Node 20/22), then state the *tested* floor in `engines`; move `RELEASE_NOTES-*.md` out of the repo root | 005 T4 covers the verification; packaging: `package.json` engines, `Formula/omp-t3.rb` unchanged (already `depends_on "node"`) | 005 FR4 | S | Low | 005 T4 verify: `node@20 bin/omp-t3 --version` exits 0 (crashed before the lazy-load fix landed) |

---

## 3. Sections

### A. UX upgrades enabled by T3 Code 0.1.15

- **R1 (usage dashboard).** T3 0.1.15 resolves the sessions dir from provider Environment
  settings: `PI_CODING_AGENT_SESSION_DIR`, else `PI_CODING_AGENT_DIR/sessions`, else
  `~/.pi/agent/sessions` [verified: supervisor fact list]. This is the first version where the
  symlink can be retired in favor of configuration. Remaining unknown: whether the Settings UI
  exposes the env editor for the Pi provider (OQ8) — if yes, R1 is pure documentation + `--check`;
  if no, remediation text must name `~/.t3/userdata/settings.json` [verified path from
  planning_docs §5.2, older build].
- **R2 (dialog translation targets).** T3 0.1.15 handles `select`, `confirm`, `input`, `editor`
  and, since omp 19.1, ignores `form` [verified: supervisor fact list]. Those three methods are
  the only viable translation targets for ask. `editor` is out (no mapping).
- **R10 (subagent-async widget).** `setWidget` is handled only for `widgetKey "subagent-async"`
  with payload lines prefixed `PI_SUBAGENT_ASYNC_JSON:` [verified: supervisor fact list]. This is
  the first T3 surface that could render bridge-owned async-child state outside the transcript.
  Strictly conditional on OQ2; a blind implementation risks corrupting the widget T3 feeds with
  its own delegate children. Status: blocked pending extraction, high upside.
- **R6 (menu contents).** Not 0.1.15-specific — the alias/subcommand drop has existed since the
  catalog bridge shipped [verified: src/commands.js] — but T3's menu is the only consumer and its
  rendering is stable, so the fix is safe to schedule now.
- **`setStatus` (watch item, not a proposal).** T3 handles `setStatus` during an active turn
  [verified: supervisor fact list]; what it renders is unverified on this machine. If it renders
  a status line, hold-open state could move there (quieter than notify). OQ2's bundle
  extraction should answer it in passing; no proposal until then.
- **Already correct, no action:** notify-mid-turn-only semantics are respected by
  `src/notices.js` (empty messages never sent, notices precede synthesized settles) [verified];
  `fork`/`get_entries`/`get_last_assistant_text` are supported by omp and pass through
  [verified: supervisor fact list + passthrough design], so T3 branching/thread-title flows work.

### B. Features enabled by omp 19.x

- **R3 (queue + per-prompt `prompt_result`).** The settlement layer's core assumption — one
  settlement announcement per turn — is now complicated by queueing (19.4.1+) and per-prompt
  results on abort/queue-removal/cost-cap (19.4.8+) [verified: supervisor fact list]. Also note
  `session_settled` now arrives "after an unsettled state becomes settled" (19.4.8) — matching
  the mirroring design [verified: settlement.js comment block].
- **R4 (interrupt → background).** 19.4.9 backgrounds interrupted bash/eval [verified]. The
  shim's abort sweep correctly terminalizes cards and cancels tracked subagents [verified:
  src/subagent.js abortSweep]; the new backgrounded-bash state is the remaining blind spot.
  `cancel_subagent` now also works on `ctx.startAgent()`-registered external agents (19.4.9)
  [verified] — irrelevant while delegation enforcement blocks native task, relevant only if the
  policy is disabled.
- **R8 / R9 / R13 (CLI surface).** `--max-cost`, `--warn-cost`, `--approval-mode`, `--profile`,
  `--session-id`, `--agent-name`, `--offline`, `--no-tools`, `--preset` all exist on omp 19.x
  [verified: supervisor fact list]. T3 only ever sends a fixed set, so these reach users only via
  shim opt-ins (R8), passthrough documentation (R9, `--approval-mode` already forwards as an
  unknown-but-forwarded flag [verified: cli.js passthrough default]), and drop retirement (R13).
- **RPC surface with no T3 caller today:** `clear_context` (19.3.0), `switch_session`/`open_session`
  (19.4.2), `manual_compaction_start/end` (consumed per 005 FR7) [verified: supervisor fact list].
  No T3 frame produces them; a custom command could expose `/omp:clear` etc., but T3 slash
  commands run as prompts, not RPC calls, so there is no honest mechanism — listed in §F.
- **Protocol facts to record, not act on:** ready advertises `supportedProtocolVersions [1,2]`,
  `maxFrameBytes 1 MB`, `maxReassembledFrameBytes 64 MB`, `supportsBashExcludeFromContext` [verified].
  R11 (conditional) and R12 (bookkeeping) are the only consumers. `get_state` gained
  `goal`, `todoPhases`, `contextUsage`, `tokensPerSecond`, `fastMode*` [verified] — T3's settle
  probe reads only `isStreaming`/`isCompacting`/`pendingMessageCount` [verified: supervisor fact
  list]; nothing actionable bridge-side.
- **omp-only surfaces (work tape, agent tray, Tern, browser relay, collab, `omp ps`, security
  scans, memory tools, checkpoints/rewind):** no RPC dialect representation reached by T3
  [assumption: they are omp-UI/CLI-local; the supervisor fact list describes them without RPC
  frames]. Out of bridge scope; §F.

### C. What omp-t3 can retire or simplify

1. **The `--offline` drop (R13).** Written against omp 18.16 ("exits on sight" [verified:
   cli.js comment]); omp has accepted the flag since 18.20.1 [verified: supervisor fact list].
   Passthrough restores parity with stock Pi behavior.
2. **Symlink primacy (R1).** Keep `--setup-symlink` as legacy, demote it in README/`--help`
   behind the env-var guidance; `--check` reports the env path first.
3. **`DEFAULT_TOOLS` injection (candidate, needs a gate).** The model-policy hook already blocks
   native `task` at the extension boundary on every launch path [verified:
   src/extension_compat.js callTool wrap; src/cli.js appends policy on all paths], so the
   `--tools` list injection + 5-round prune loop may be redundant enforcement. Removing it would
   delete the launcher's most complex path (pre-flight probes [verified: bin/omp-t3]). Trade-off:
   with injection off, the model *sees* `task` and hits a hook error instead of never seeing it;
   prompt hygiene worsens. Gate: live verification that the hook blocks task reliably with
   `OMPT3_DELEGATE_TASKS` on and the list not injected; keep the injection if any doubt. Do not
   schedule without that evidence.
4. **Catalog pruning (conditional, R11).** Only if OQ3 proves T3 reassembles chunked frames;
   pruning then becomes the fallback path rather than the core. Zero-fork rule respected: the
   prune+persist machinery stays either way.
5. **Repo root release notes.** Six `RELEASE_NOTES-*.md` files sit in the repo root [verified:
   ls]; npm `files` already excludes them [verified: package.json]. Move to `docs/releases/` at
   the next major for repo hygiene. Cosmetic.

### D. Drift diagnostics and upgrade UX (doctor, --check, update, version advisory)

- **R5** is the centerpiece (contract probes at `--check` time, complementing 005 FR3's launch
  shapes). Probe list: ready-frame keys; command catalog push arrives post-ready;
  `set_subagent_subscription {level:"events"}` acked; `get_state` carries
  `queuedMessageCount`/`hasPendingAsyncWork`; settle promise observed on a *local* command turn
  (a `/stats`-class builtin exercises `agentInvoked:false` settlement without a model call
  [verified: commands.js settlement path handles `agentInvoked:false`]). All probes are
  model-free.
- **R12** extends the doctor's `lastGood` record with the ready-frame contract keys; drift
  signatures must stay stable per planning_docs §7.3 (issue dedup depends on them).
- **R7** closes the advisory loop: T3 0.1.15 compares `--version` line 1 against npm latest of
  `@earendil-works/pi-coding-agent` (1.8.0 today) [verified]. Two consequences: (a) the next
  release's Pi base MUST be ≥ 1.8.0 or every user sees a version advisory — 005's
  `RELEASE_NOTES-v1.8.0.md` naming already assumes this [verified: 005 tasks T10]; (b) the
  release runbook needs a step that reads that npm version at publish time (no CI exists to
  enforce it [verified: no `.github/workflows`]).
- **Watchdog extension (fold into R3):** the settle watchdog arms on
  `prompt_result{agentInvoked:true, sessionSettled:true}` [verified: doctor.js]; per-prompt
  semantics change what "announced" means — R3's pins should assert the watchdog neither
  double-fires nor misses under queueing.

### E. Packaging and install UX (npm, Homebrew, Node floor)

- **R14:** the `engines >=18` claim vs the top-level `node:sqlite` require is a real crash today
  on Node 20 for *every* subcommand [verified by code read; live confirm = 005 T4's command].
  005 FR4 already specifies the lazy-load fix and a Node 20/22 test matrix — treat as scheduled,
  keep the E-section slot so the floor claim ships with it.
- **Formula:** installs from the npm tarball with `depends_on "node"` and a `--version` smoke
  test [verified: Formula/omp-t3.rb]. Adequate; do not add `--check` to the brew test (it spawns
  omp and would break brew's sandbox). The formula retarget ritual (sha256 bump per release
  [verified: recent commits]) is manual and error-prone — a release-runbook line (R7's runbook)
  should include the `shasum -a 256` step; no automation is warranted at this repo size.
- **npx path:** `npx omp-t3 --check` is the documented zero-install trial [verified: README];
  R5 makes that trial genuinely predictive. No packaging change needed.
- **`bin` wrapper:** `bin/omp-t3` is a plain Node script [verified]; shebang relies on `env node`
  — fine under both npm and brew (both put node on PATH). No change.

### F. Not recommended, with reasons

1. **Click-to-open subagent rows via synthetic fields.** The renderer's contract is
   `childThreadId !== null`, hardcoded null in the Pi adapter; unknown `results[]` fields are
   dropped [verified: specs/002 gap report]. The upstream ask stands; nothing changed in 0.1.15's
   fact list to reopen it.
2. **Faking openability through the `subagent-async` widget.** Even if OQ2 shows the schema,
   foreign entries risk corrupting T3's own delegate-tray state, and native-task children have no
   T3 thread id to open. Delegate children are *already* openable via T3's own orchestration —
   the widget adds nothing for them. Ship only if OQ2 reveals a bridge-exclusive win.
3. **Parsing form HTML to synthesize dialogs.** HTML scraping of `html` payloads breaks on every
   omp restyle; R2 proceeds only on structured payload evidence (OQ1).
4. **Enabling omp's session auto-retry.** Still net-negative: mid-stream retry duplicates content
   already committed to the thread; T3's attempt retry is the correct layer [verified: README +
   planning_docs §4.6 decision].
5. **Cross-session approval caching.** Cut in 002 R3 with evidence [verified: research.md R3];
   T3 0.1.15's fact list adds no suppression hook. Stays cut.
6. **Exposing `clear_context`/`switch_session`/`open_session` as slash commands.** T3 slash
   commands dispatch as `prompt`, not RPC [verified: commands.js prompt path]; omp builtins that
   wrap them already surface via the catalog bridge where they exist. A bridge-injected fake
   command would be a look-alike (forbidden pattern in this repo).
7. **Bridging `ctx.startAgent()` external agents into omp's registry.** Duplicates T3's
   delegation ownership (delegate_task children are T3 threads); cancel paths already exist
   bridge-side for omp children and T3-side for delegates. Complexity for no user-visible gain.
8. **Adopting protocol version 2 wholesale.** No concrete need identified; version negotiation is
   omp-controlled and the shim is dialect-stable. Record keys (R12), don't switch.
9. **Surfacing omp-only surfaces (work tape, Tern, browser relay, memory tools, checkpoints) in
   T3 menus.** No RPC frames reach the shim for them [assumption, §B]; faking menu entries for
   features T3 cannot drive is a dead-end look-alike.

---

## 4. Open questions that need a live test

Each names the exact test. None requires calling a real model.

- **OQ1 — omp 19.4.9 `form` payload schema (gates R2).**
  `readlink -f /opt/homebrew/bin/omp`, then grep the bundled JS for `method:"form"` /
  `method: 'form'` and the ask-tool payload construction. Determine: is `html` the only content,
  or does the frame (or a sibling field) carry structured choices/defaults? Also extract the
  timeout semantics (who enforces). Decision rule: structured fields → build R2 translation;
  HTML-only → keep 005 fail-fast as final and close R2's upgrade path.
- **OQ2 — T3 0.1.15 `subagent-async` widget parser (gates R10; informs `setStatus`).**
  Locate the running T3 runtime bundle first — `~/.t3/runtime/versions` does not exist on this
  machine [verified], so use `ps aux | grep -i t3` / the app install dir to find the 0.1.15
  bundle (the 002 research used the embedded `provider-pi` source inside the `t3` binary).
  Grep for `PI_SUBAGENT_ASYNC_JSON` and `"subagent-async"`; extract the line schema (fields,
  required keys), whether entries render clickable thread links, and whether unknown/foreign
  entries are tolerated or clobber T3's own delegate rows. Also record what `setStatus` renders.
- **OQ3 — chunked-frame reassembly in T3 0.1.15 (gates R11).**
  Same bundle: grep the Pi driver's frame reader for `maxReassembledFrameBytes`, `chunk`,
  `reassembl`, and the protocol-version handshake. If absent → close R11 permanently; if
  present → a pipeline pin feeds a chunked > 1 MB catalog response through `bin/omp-t3` and the
  reassembled bytes must reach the client side unchanged.
- **OQ4 — per-prompt `prompt_result` correlation (gates R3's design).**
  Step 1 (now, no model): grep omp 19.4.9 source for `prompt_result` emission sites (abort path,
  queue-removal path, cost_cap path) and record whether the frame carries a prompt/session
  correlation id. Step 2 (next verified release run, needs one real turn): drive `bin/omp-t3`
  with a scripted stdio client: `prompt` → `abort` → immediate second `prompt`; capture all
  `prompt_result`/`session_settled` frames; assert the synthesized `agent_settled.aborted` lands
  on the right turn and settles fire exactly once per turn.
- **OQ5 — background-job control surface (gates R4's cancellation half).**
  Now, no model: grep omp 19.4.9 source for the interrupt→background path and any RPC command
  that lists or kills background jobs (cross-check `omp ps --help`). Record command names and
  payloads. Also (no model): `printf '' | /opt/homebrew/bin/omp --mode rpc --no-session --offline`
  must reach `ready` — this is simultaneously the R13 merge gate for `--offline` passthrough.
- **OQ6 — catalog push on omp 19.4.9 (grounds R6, R5 probe design).**
  `printf '' | omp --mode rpc --no-session` with a capture harness on stdout: record the first
  ~20 frames after `ready` (is `available_commands_update` still pushed?), then send
  `{"type":"get_available_commands"}` and inspect the response for `aliases`/`subcommands`
  shapes — the exact fields R6 would project.
- **OQ7 — `PI_CODING_AGENT_DIR` vs `--profile` precedence (gates R9).**
  Grep omp 19.4.9 source for the agent-dir resolution order (env vs profile config). If env
  wins, R9 must unset the env override when `--profile` is present; if profile wins, the current
  hardcode is merely redundant. Do not ship R9 before this is answered.
- **OQ8 — T3 provider Environment settings exposure (grounds R1's remediation text).**
  User-facing check: T3 Settings → Providers → Pi — does an Environment/env editor exist?
  Fallback: grep the 0.1.15 bundle's provider settings schema for the pi provider's env field.
  Output feeds R1's `--check` message (UI path vs settings.json path).
- **OQ9 — Node-floor confirm (grounds R14).**
  `/opt/homebrew/opt/node@20/bin/node bin/omp-t3 --version` — crashed with a `node:sqlite`
  module error while the require was top-level [verified by code read]; the lazy load is now
  landing concurrently (src/extension_compat.js loads `node:sqlite` inside a try, line 122).
  Run the command after 005 FR4's edit set is complete: must exit 0 on Node 20, and the
  `engines` floor should then be set to the actually-tested minimum.

---

## Appendix A — Commands run during this research (all read-only)

| Command | Result |
|---|---|
| `git status --short`, `git log --oneline -5` | Only `?? specs/005-upstream-drift-omp19-t3-0.1.15/`; HEAD `4a4ad46` |
| `ls -ld ~/.pi/agent/sessions ~/.pi/agent ~/.omp/agent/sessions` | `~/.pi/agent/sessions` is a **real directory** (not a symlink); `~/.omp/agent/sessions` actively modified today |
| `/opt/homebrew/bin/omp --version` | `omp/19.4.9` |
| `ls ~/.t3/runtime/versions` | Absent on this machine (T3 runtime lives elsewhere here) |
| `env \| grep -i 'pi_coding\|t3_pi\|omp'` (names only) | `PI_CODING_AGENT_DIR`, `T3_PI_MCP_EXTENSION_PATH`, `T3_PI_RUNTIME_MODE` present; `PI_CODING_AGENT_SESSION_DIR` **absent** |
| Repo reads | README.md; all `src/*.js` headers + relevant bodies; `bin/omp-t3`; specs 001–005 (spec/tasks/research/contracts listings, gap report); planning_docs translator spec; Formula; package.json; test/ listing |

`npm test` was not run (no source, test, or doc file was modified; the only write is this report).
