'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { probeContract } = require('../src/contract_probe');

// Small enough that the timeout paths finish fast, large enough that node
// startup plus a handful of frames never races the run budget.
const FAST_TIMEOUT_MS = 400;

const CHECK_NAMES = [
  'ready frame',
  'subagent subscription accepted',
  'get_commands answer',
  'get_state answer',
  'get_available_models answer',
  'shutdown on stdin EOF'
];

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeFakeLauncher(dir, name, body) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, '#!' + process.execPath + '\n' + body);
  fs.chmodSync(file, 0o755);
  return file;
}

// Reaches ready, confirms the subscription, and answers every probe request.
// The get_state payload comes from the environment so a test can drop one
// field without a second copy of the whole launcher.
const ANSWERING_BODY = `
'use strict';
const readline = require('node:readline');
const send = (frame) => process.stdout.write(JSON.stringify(frame) + '\\n');
const stateData = JSON.parse(process.env.PROBE_STATE_DATA);
send({ type: 'ready', protocolVersion: 1 });
send({ type: 'response', command: 'set_subagent_subscription', success: true });
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let req;
  try { req = JSON.parse(line); } catch { return; }
  if (req.id === 'ompt3-probe-1') send({ id: req.id, type: 'response', command: 'get_commands', success: true, data: { commands: [{ name: 'compact', source: 'skill' }] } });
  if (req.id === 'ompt3-probe-2') send({ id: req.id, type: 'response', command: 'get_state', success: true, data: stateData });
  if (req.id === 'ompt3-probe-3') send({ id: req.id, type: 'response', command: 'get_available_models', success: true, data: { models: [{ id: 'mock' }] }, models: [{ id: 'mock' }] });
});
`;

// Prints ready and then never answers again; it ignores stdin EOF, so only
// the probe's own cleanup can stop it.
const SILENT_BODY = `
'use strict';
const fs = require('node:fs');
process.stdout.write(JSON.stringify({ type: 'ready', protocolVersion: 1 }) + '\\n');
fs.writeFileSync(process.env.PROBE_PID_FILE, String(process.pid));
setInterval(() => {}, 1000);
`;

const FULL_STATE = { isStreaming: false, isCompacting: false, queuedMessageCount: 0, pendingMessageCount: 0 };
const STATE_WITHOUT_PENDING = { isStreaming: false, isCompacting: false, queuedMessageCount: 0 };

test('probe passes every contract promise against a launcher that answers them all', async (t) => {
  const dir = makeTempDir(t, 'ompt3-probe-ok-');
  const launcherPath = writeFakeLauncher(dir, 'launcher.cjs', ANSWERING_BODY);
  const results = await probeContract({
    launcherPath,
    timeoutMs: FAST_TIMEOUT_MS,
    env: { PROBE_STATE_DATA: JSON.stringify(FULL_STATE) }
  });
  assert.deepEqual(results.map((r) => r.name), CHECK_NAMES);
  assert.deepEqual(results.map((r) => r.ok), [true, true, true, true, true, true]);
  assert.equal(results[0].detail, 'protocolVersion 1');
  assert.equal(results[1].detail, 'accepted');
  assert.equal(results[2].detail, '1 commands');
  assert.equal(results[3].detail, 'settle probe fields present');
  assert.match(results[4].detail, /^1 models, \d+(\.\d+)? KB$/);
  assert.equal(results[5].detail, 'exit code 0');
});

test('probe times out the unanswered checks quickly and leaves no child behind', async (t) => {
  const dir = makeTempDir(t, 'ompt3-probe-silent-');
  const launcherPath = writeFakeLauncher(dir, 'launcher.cjs', SILENT_BODY);
  const pidPath = path.join(dir, 'child.pid');
  const startedAt = Date.now();
  const results = await probeContract({
    launcherPath,
    timeoutMs: FAST_TIMEOUT_MS,
    env: { PROBE_PID_FILE: pidPath }
  });
  // The checks share one run budget, so a launcher that never answers must
  // not cost timeoutMs per remaining check.
  assert.ok(Date.now() - startedAt < 2000, 'the silent-launcher run must stay well under two seconds');
  assert.equal(results[0].ok, true);
  for (const index of [1, 2, 3, 4, 5]) {
    assert.equal(results[index].ok, false, results[index].name + ' must fail');
    assert.match(results[index].detail, /^timed out/);
  }
  const pid = Number(fs.readFileSync(pidPath, 'utf8'));
  assert.throws(() => process.kill(pid, 0), /ESRCH/, 'the silent launcher must be gone once the probe returns');
});

test('probe names the missing get_state field and fails only that check', async (t) => {
  const dir = makeTempDir(t, 'ompt3-probe-state-');
  const launcherPath = writeFakeLauncher(dir, 'launcher.cjs', ANSWERING_BODY);
  const results = await probeContract({
    launcherPath,
    timeoutMs: FAST_TIMEOUT_MS,
    env: { PROBE_STATE_DATA: JSON.stringify(STATE_WITHOUT_PENDING) }
  });
  assert.deepEqual(results.filter((r) => !r.ok).map((r) => r.name), ['get_state answer']);
  assert.match(results[3].detail, /pendingMessageCount/);
  assert.equal(results[5].detail, 'exit code 0');
});

test('probe fails every check without throwing when the launcher path does not exist', async (t) => {
  const dir = makeTempDir(t, 'ompt3-probe-missing-');
  // process.execPath exists, so spawn itself succeeds and node exits with a
  // loader error; every check must still fail and the call must resolve.
  const results = await probeContract({
    launcherPath: path.join(dir, 'no-such-launcher.cjs'),
    timeoutMs: FAST_TIMEOUT_MS
  });
  assert.deepEqual(results.map((r) => r.name), CHECK_NAMES);
  assert.deepEqual(results.map((r) => r.ok), [false, false, false, false, false, false]);
  for (const result of results) assert.match(result.detail, /^exit code 1/);
});
