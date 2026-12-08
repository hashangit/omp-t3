# AGENTS.md — omp-t3

## Gatekeeper review gate

Gatekeeper is a project-local, gitignored install under `.agents/skills/`: `gatekeeper/` (router), `gatekeeper-review/`, and `gatekeeper-release/`. It is not part of the repository, so a fresh clone does not have it; check that it is present before relying on the gate. When it is installed, agents that scan `.agents/skills/` natively (Amp, Cursor, Codex, Gemini CLI, Copilot) discover it directly, and every agent-specific skills dir — `.claude/skills/`, `.opencode/skills/`, `.codex/skills/`, `.cursor/skills/`, `.gemini/skills/`, `.github/skills/`, `.cline/skills/` — holds symlinks to the canonical `.agents/skills/` copies. If it is absent, the gate cannot run as designed and the owner decides per release whether to restore it or waive it; a waiver and the independent fresh-session reviews that stand in are recorded in `Reviews/` (waived for 1.8.0: `Reviews/2026-12-08-1.8.0-review-R*.md`).

Edit the canonical copies in `.agents/skills/` only — every agent-specific dir is a symlink bridge, so changes propagate. Each skill's `config.sh` is the source of truth, mirrored in its Configuration section.

- **Nobody grades their own exam.** Hand the gate to an independent fresh session; if that isolation is unavailable, the gate reports `BLOCKED`.
- Run the gate on a clean, committed HEAD before any push, version bump, or release cut. Uncommitted implementation changes block it.
- **Review is the default** after implementation. Enter Release only on an explicit user request or explicit confirmation. The gate prerequisite and a PASS never authorize commits, bumps, tags, pushes, publishing, or CI retries.
- Work orders are `specs/<spec>/tasks.md`; every `[x]` claim must be true at the seal, with a `verify:` line per task.
- Review receipts are written to `Reviews/`.
- Reviewer switches: Red Team, Code Reviewer, Security Reviewer, Scrutinizer, Repo Auditor, Ponytail Reviewer, Architect — all **Enabled**.
- **Release (manual)**: no tag-triggered workflow exists in this repository. The owner cuts a release by hand, in this order: gate on a clean, committed HEAD → release commit (version bump and README changelog entry) → tag `vX.Y.Z` (plain semver only — the prerelease `1.3.0-N` scheme ended with 1.3.0-6; 1.4.0 onward is plain `X.Y.Z`) → fast-forward `main` and push → GitHub Release from the committed `RELEASE_NOTES-vX.Y.Z.md` → `npm publish` (confirm `latest` moved) → Homebrew tap `hashangit/homebrew-omp-t3`, a separate repository whose `Formula/omp-t3.rb` pulls the npm tarball; retarget it to the published tarball's sha256, then `brew update && brew upgrade hashangit/omp-t3/omp-t3`. The `Formula/omp-t3.rb` in this repository is a mirror of the tap's formula and must be kept identical. The gate on a clean, committed HEAD still precedes any push, bump, or tag. **Scheme note (owner decision, 2026-10-24):** when npm already holds the plain base (`1.4.0`), subsequent shim iterations resume the `<base>-<N>` prerelease form (`1.4.0-1`, `1.4.0-2`, …) so each publish stays a distinct, npm-legal version; plain `X.Y.Z` remains the form for fresh base drops.

When the package is installed, see `.agents/skills/gatekeeper/SKILL.md` for the router and its `references/setup.md` for configuration rules.

## Subagents

For long-running delegated tasks, use T3's `delegate_task` MCP tool (target `providerInstanceId: "pi"`) instead of the native `task` tool so child sessions are created as openable T3 threads.

### Model Restrictions for Subagents

- **Disallowed Models**: **GPT Sol**, **Opus**, or **GLM 5.3** are **strictly not allowed** to be used for subagents.
- **Allowed Models**: Only **GLM 5.3 Flash**, **Gemini 3.8 Flash**, and **DeepSeek V4.1 Flash** are allowed to be used for subagents.
