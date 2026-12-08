# Upstream drift work order

Base: `4a4ad46` (`main`, 1.5.2 formula retarget).

- [x] T1 `--no-tools` launches add no policy extension, prompt appendix, or tool list, and skip the readiness probe (FR1, FR2).
  verify: `node --test test/cli.test.js test/launcher.test.js`; `./bin/omp-t3 --mode rpc --no-session --offline --no-extensions --no-tools` reaches `ready` (1.5.2 exits 2).
- [x] T2 `--check` requires `ready` from T3's text-generation and default launch shapes (FR3).
  verify: `./bin/omp-t3 --check` prints a PASS line for each shape; a launcher test shows a fake omp that never answers turns the step into FAIL.
- [x] T3 Launcher tests signal only a process group that is still running.
  verify: `node --test test/launcher.test.js` passes three consecutive runs.
- [x] T4 `node:sqlite` loads lazily; the suite runs on Node 20 and 22 (FR4).
  verify: `/opt/homebrew/opt/node@20/bin/node bin/omp-t3 --version` exits 0; suite results per Node version recorded in `RELEASE_NOTES-v1.8.0.md`.
- [x] T5 Deferral ledger reads the newest `extension_startup:v<N>:` row (FR5).
  verify: `node --test test/extension_compat_ledger.test.js`; `./bin/omp-t3 --check` reports deferral active on this machine.
- [x] T6 Upstream stdin EOF ends omp's stdin (FR6).
  verify: `timeout 15 ./bin/omp-t3 --mode rpc --no-session </dev/null` exits without timeout; proxy pipeline test.
- [x] T7 `manual_compaction_*` frames are consumed; a skipped manual compaction completes the card (FR7).
  verify: `node --test test/settlement.test.js`.
- [x] T8 `ask` is not in the default tool list; the delegation appendix says to ask in plain text (FR8).
  verify: `node --test test/delegate-enforcement.test.js`; README "Delegation enforcement" states the behavior.
- [x] T9 README.md and `--help` describe T1 to T8 and T13 (FR9).
  verify: README.md sections "Installation", "Verify your environment", "How it works", "Delegation enforcement", "CLI"; `./bin/omp-t3 --help`.
- [x] T10 `RELEASE_NOTES-v1.8.0.md` states observed results only.
  verify: each claim in the notes matches a command output; `npm view omp-t3@1.8.0` returns E404.
- [x] T11 Full suite and diagnostic pass (SC1, SC2).
  verify: `npm test`; `npm run check`.
- [x] T13 A frame that only quotes the catalog-push literal reaches T3 Code (FR10).
  verify: `node --test test/commands.test.js` covers streamed text quoting the literal, a malformed line containing it, and a real push.
- [x] T12 Independent fresh-session review of the committed candidate (SC5).
  verify: `Reviews/2026-12-08-1.8.0-review-R1-code.md` and `Reviews/2026-12-08-1.8.0-review-R2-release.md` pass on cf99cb1 (0 P0, 0 P1 each); `Reviews/2026-12-08-1.8.0-review-R3-fixes.md` passes the review-fix commit f660caa (0 P0, 0 P1). The gatekeeper skill package is absent from this checkout, so these are not router-issued receipts.
