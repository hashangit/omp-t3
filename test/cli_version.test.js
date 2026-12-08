'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const pkg = require('../package.json');
const { shimVersionInfo } = require('../src/cli.js');

test('shimVersionInfo splits pi base from iteration counter', () => {
  const info = shimVersionInfo('1.3.0-1');
  assert.equal(info.piBase, '1.3.0');
  assert.equal(info.iteration, '1');
  assert.equal(info.full, '1.3.0-1');

  const plain = shimVersionInfo('1.3.0');
  assert.equal(plain.piBase, '1.3.0');
  assert.equal(plain.iteration, '0');

  // 4-segment and malformed versions are rejected (npm could never publish them)
  assert.equal(shimVersionInfo('1.3.0.1'), null);
  assert.equal(shimVersionInfo('banana'), null);
});

test('package version is a Pi base with an optional iteration counter', () => {
  // A fresh base drop is plain X.Y.Z; later iterations of the same base add -<N>.
  const info = shimVersionInfo();
  assert.ok(info, `package.json version "${pkg.version}" must be X.Y.Z or X.Y.Z-<N>`);
  assert.equal(info.full, pkg.version);
});
