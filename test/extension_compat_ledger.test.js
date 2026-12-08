'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  adaptT3ExtensionArgs,
  deferralLedgerKey,
  readDeferralLedger
} = require('../src/extension_compat.js');

// node:sqlite needs Node >= 22.13 without flags and the suite must load on
// Node 20 too, so the require itself sits inside the probe; fixture tests skip.
let DatabaseSync = null;
try {
  DatabaseSync = require('node:sqlite').DatabaseSync;
  // eslint-disable-next-line no-new
  new DatabaseSync(':memory:');
} catch {
  DatabaseSync = null;
}
const sqliteAvailable = DatabaseSync !== null;

test('readDeferralLedger reports data, never throws: db missing', () => {
  const result = readDeferralLedger({
    extensionPath: '/nowhere/compat.ts',
    agentDbPath: path.join(os.tmpdir(), 'omp-t3-no-such-agent.db')
  });
  assert.equal(result.found, false);
  assert.equal(result.deferrable, null);
  assert.ok(result.error);
});

test('readDeferralLedger reports a missing row and a present deferred row', { skip: !sqliteAvailable }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-t3-ledger-'));
  const dbPath = path.join(dir, 'agent.db');
  const compatPath = path.join(dir, 'pi-t3-mcp-extension.compat.ts');
  fs.writeFileSync(compatPath, '// adapted\n'.repeat(32));

  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE cache (key TEXT PRIMARY KEY, value TEXT)');
  db.close();

  // Before omp ever evaluated the extension: no row yet.
  const before = readDeferralLedger({ extensionPath: compatPath, agentDbPath: dbPath });
  assert.equal(before.found, false);
  assert.equal(before.error, null, 'missing row is a clean "not yet", not a failure');

  // omp's row: { fingerprint: "<size>:<mtimeMs>", deferrable: true }
  const stat = fs.statSync(compatPath);
  const writer = new DatabaseSync(dbPath);
  writer.prepare('INSERT INTO cache (key, value) VALUES (?, ?)').run(
    deferralLedgerKey(compatPath),
    JSON.stringify({ fingerprint: `${stat.size}:${stat.mtimeMs}`, deferrable: true })
  );
  writer.close();

  const after = readDeferralLedger({ extensionPath: compatPath, agentDbPath: dbPath });
  assert.equal(after.found, true);
  assert.equal(after.deferrable, true);
  assert.equal(after.fingerprintMatches, true, 'fingerprint must match the current compat copy');

  // Stale fingerprint (file changed after the two launches): informational
  fs.writeFileSync(compatPath, '// adapted + touched\n');
  const stale = readDeferralLedger({ extensionPath: compatPath, agentDbPath: dbPath });
  assert.equal(stale.found, true);
  assert.equal(stale.deferrable, true);
  assert.equal(stale.fingerprintMatches, false);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('readDeferralLedger flags a row that never became deferrable', { skip: !sqliteAvailable }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-t3-ledger-'));
  const dbPath = path.join(dir, 'agent.db');
  const compatPath = path.join(dir, 'compat.ts');
  fs.writeFileSync(compatPath, '// x\n');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE cache (key TEXT PRIMARY KEY, value TEXT)');
  db.prepare('INSERT INTO cache (key, value) VALUES (?, ?)').run(
    deferralLedgerKey(compatPath),
    JSON.stringify({ fingerprint: '1:1', deferrable: false })
  );
  db.close();

  const result = readDeferralLedger({ extensionPath: compatPath, agentDbPath: dbPath });
  assert.equal(result.deferrable, false, '--check renders WARN for eager loading');

  fs.rmSync(dir, { recursive: true, force: true });
});

test('readDeferralLedger picks the highest-N ledger row for the extension path', { skip: !sqliteAvailable }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-t3-ledger-'));
  const dbPath = path.join(dir, 'agent.db');
  const compatPath = path.join(dir, 'compat.ts');
  fs.writeFileSync(compatPath, '// v3 body\n'.repeat(8));
  const stat = fs.statSync(compatPath);
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE cache (key TEXT PRIMARY KEY, value TEXT)');
  const insert = db.prepare('INSERT INTO cache (key, value) VALUES (?, ?)');
  // omp bumps the key's format version and leaves old-format rows behind;
  // a stale row whose own fingerprint matches must still lose to the newest.
  insert.run(deferralLedgerKey(compatPath, 1), JSON.stringify({ fingerprint: '1:1', deferrable: false }));
  insert.run(
    deferralLedgerKey(compatPath, 3),
    JSON.stringify({ fingerprint: `${stat.size}:${stat.mtimeMs}`, deferrable: true })
  );
  // Another extension's row (any N) must not leak into this result.
  insert.run(deferralLedgerKey(path.join(dir, 'other.ts'), 2), JSON.stringify({ fingerprint: '2:2', deferrable: false }));
  db.close();

  const result = readDeferralLedger({ extensionPath: compatPath, agentDbPath: dbPath });
  assert.equal(result.found, true);
  assert.equal(result.deferrable, true, 'newest v3 row wins over the stale v1 row');
  assert.equal(result.fingerprint, `${stat.size}:${stat.mtimeMs}`, 'value comes from the newest row');
  assert.equal(result.fingerprintMatches, true, 'fingerprintMatches reflects the newest row');

  fs.rmSync(dir, { recursive: true, force: true });
});

test('readDeferralLedger accepts a mid-version row when no newer one exists', { skip: !sqliteAvailable }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-t3-ledger-'));
  const dbPath = path.join(dir, 'agent.db');
  const compatPath = path.join(dir, 'compat.ts');
  fs.writeFileSync(compatPath, '// only v2\n');
  const stat = fs.statSync(compatPath);
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE cache (key TEXT PRIMARY KEY, value TEXT)');
  db.prepare('INSERT INTO cache (key, value) VALUES (?, ?)').run(
    deferralLedgerKey(compatPath, 2),
    JSON.stringify({ fingerprint: `${stat.size}:${stat.mtimeMs}`, deferrable: true })
  );
  db.close();

  const result = readDeferralLedger({ extensionPath: compatPath, agentDbPath: dbPath });
  assert.equal(result.found, true);
  assert.equal(result.deferrable, true);
  assert.equal(result.fingerprintMatches, true);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('readDeferralLedger reports an unreadable value instead of guessing deferrable', { skip: !sqliteAvailable }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-t3-ledger-'));
  const dbPath = path.join(dir, 'agent.db');
  const compatPath = path.join(dir, 'compat.ts');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE cache (key TEXT PRIMARY KEY, value TEXT)');
  db.prepare('INSERT INTO cache (key, value) VALUES (?, ?)').run(deferralLedgerKey(compatPath, 3), 'not json');
  db.close();

  const result = readDeferralLedger({ extensionPath: compatPath, agentDbPath: dbPath });
  assert.equal(result.found, true);
  assert.equal(result.deferrable, null, 'an unreadable value proves nothing about deferral');
  assert.equal(result.error, 'ledger value is not valid JSON');

  fs.rmSync(dir, { recursive: true, force: true });
});

test('deferralLedgerKey keeps the v1 default and takes an explicit version', () => {
  assert.equal(deferralLedgerKey('/a/b.ts'), 'extension_startup:v1:/a/b.ts');
  assert.equal(deferralLedgerKey('/a/b.ts', 3), 'extension_startup:v3:/a/b.ts');
});

test('extension adaptation still targets the compat copy whose ledger is checked', async () => {
  // Ties FR12's ledger check to the path the proxy actually launches: the
  // adapted copy key must be the same file adaptT3ExtensionArgs rewrites to.
  const source = [
    'export const handler = (pi) => {',
    '  const commands = pi.getCommands().filter((command) => command.source === "skill");',
    '  const client = createMcpClient(endpoint, token);',
    '  // ...',
    '};'
  ].join('\n');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-t3-adapt-'));
  const extPath = path.join(dir, 'pi-t3-mcp-extension.ts');
  fs.writeFileSync(extPath, source);

  const cachePath = path.join(dir, 'cache', 'pi-t3-mcp-extension.compat.ts');
  const { args, extensionPath } = await adaptT3ExtensionArgs(
    ['--mode', 'rpc-ui', '--extension', extPath],
    { cachePath }
  );
  assert.equal(extensionPath, cachePath);
  assert.ok(args.includes(cachePath));
  fs.rmSync(dir, { recursive: true, force: true });
});
