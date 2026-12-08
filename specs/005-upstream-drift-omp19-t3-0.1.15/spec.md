# Upstream Drift Specification (omp 19.x, T3 Code 0.1.15, Pi 1.8.0)

`omp-t3` 1.5.2 was last verified against omp 18.16.0 and T3 Code 0.1.7. This work order restores
correctness on omp 19.4.9 and T3 Code 0.1.15 and brings the reported Pi base to 1.8.0 at release
time, without changing behavior that still holds.

## Requirements

- FR1: `--no-tools` launches start. T3 Code 0.1.15 runs thread-title and branch-name generation as
  `--mode rpc --no-session --offline --no-extensions --no-tools`; omp 19.2.0+ rejects `--no-tools`
  combined with `--extension`, so no policy extension, prompt appendix, or tool list may be added,
  and no readiness probe is needed.
- FR2: A `--no-tools` session cannot load the policy extension, so an explicit `--tools` list that
  contains `task` is refused while the model policy is active. An inactive policy passes it through.
- FR3: `--check` spawns the launch shapes T3 Code uses and requires `ready` from each, so a broken
  launch path cannot pass the diagnostic.
- FR4: `node:sqlite` loads only on the one path that needs it (`--check` deferral ledger). Every
  other command runs on Node without the module, and `engines.node` states the tested floor.
- FR5: The deferral ledger check reads the newest `extension_startup:v<N>:` row omp wrote.
- FR6: When T3 Code closes the shim's stdin, the shim closes omp's stdin.
- FR7: omp's `manual_compaction_start` / `manual_compaction_end` frames never reach T3 Code. A
  manual compaction omp reports as skipped completes the compaction card with omp's reason as the
  summary instead of failing the turn.
- FR8: omp's `ask` tool does not leave a turn waiting on a dialog T3 Code cannot show.
- FR9: README.md and `--help` describe the implemented behavior. Release notes state only results
  that were observed.
- FR10: A downstream frame is consumed only when its parsed `type` says so. Streamed text or tool output that merely contains the catalog-push literal reaches T3 Code.

## Acceptance Criteria

- SC1: `npm test` passes on Node 26 and on the Node floor declared in `package.json`.
- SC2: `npm run check` passes, including both launch shapes, on omp 19.4.9.
- SC3: `./bin/omp-t3 --mode rpc --no-session --offline --no-extensions --no-tools` reaches `ready`
  (1.5.2 exits 2).
- SC4: `timeout 15 ./bin/omp-t3 --mode rpc --no-session </dev/null` exits without the timeout.
- SC5: An independent fresh session reviews the committed candidate and reports no P0.
