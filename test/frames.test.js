'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  frameHas,
  requestIdOf,
  stripProviderPrefix,
  atomicWriteFileSync,
  ompAgentDir
} = require('../src/frames.js');

test('frameHas matches both JSON spacings and nothing else', () => {
  assert.equal(frameHas('{"type":"a","id":1}', 'type', 'a'), true);
  assert.equal(frameHas('{"type": "a","id":1}', 'type', 'a'), true);
  assert.equal(frameHas('{"type":"ab"}', 'type', 'a'), false, 'no prefix matches');
  assert.equal(frameHas('{"kind":"a"}', 'type', 'a'), false, 'field must match');
  assert.equal(frameHas('{"type":"b"}', 'type', 'a'), false, 'value must match');
  // A cheap text probe: the pattern can appear in prose on a non-JSON line,
  // which is exactly why consumers parse before they consume.
  assert.equal(frameHas('notice: frame "type":"a" was logged', 'type', 'a'), true);
});

test('requestIdOf returns the id with its original JSON type, or undefined', () => {
  assert.equal(requestIdOf('{"type":"get_commands","id":7}'), 7);
  assert.equal(typeof requestIdOf('{"type":"get_commands","id":7}'), 'number');
  assert.equal(requestIdOf('{"type":"get_commands","id":"req-9"}'), 'req-9');
  assert.equal(requestIdOf('{"type":"get_commands"}'), undefined);
  assert.equal(requestIdOf('not json at all'), undefined);
  // Recoverable from a malformed line: parse fails but the id is legible.
  assert.equal(requestIdOf('{"type":"x","id":"late-1"} trailing noise'), 'late-1');
  assert.equal(requestIdOf('{"type":"x","id":42} trailing noise'), 42);
});

test('stripProviderPrefix removes a doubled prefix and leaves other providers alone', () => {
  assert.equal(stripProviderPrefix('zai/glm-5', 'zai'), 'glm-5');
  assert.equal(stripProviderPrefix('zai/zai/glm-5', 'zai'), 'glm-5', 'repeated prefix collapses');
  assert.equal(stripProviderPrefix('openai/gpt', 'zai'), 'openai/gpt', 'other providers untouched');
  assert.equal(stripProviderPrefix('zai/', 'zai'), 'zai/', 'a bare prefix is a real id; keep it');
});

test('atomicWriteFileSync writes the target and leaves no temp file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ompt3-atomic-'));
  try {
    const file = path.join(dir, 'out.yml');
    atomicWriteFileSync(file, 'hello\n');
    assert.equal(fs.readFileSync(file, 'utf8'), 'hello\n');
    assert.deepEqual(fs.readdirSync(dir), ['out.yml'], 'no temp residue on success');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('atomicWriteFileSync cleans its temp file and leaves the target untouched on failure', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ompt3-atomic-'));
  try {
    const file = path.join(dir, 'out.yml');
    fs.writeFileSync(file, 'keep\n');
    assert.throws(() => atomicWriteFileSync(file, 42), TypeError, 'a non-string payload must fail loudly');
    assert.equal(fs.readFileSync(file, 'utf8'), 'keep\n');
    assert.deepEqual(fs.readdirSync(dir), ['out.yml'], 'no temp residue after failure');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ompAgentDir honors PI_CODING_AGENT_DIR and defaults to ~/.omp/agent', () => {
  const prev = process.env.PI_CODING_AGENT_DIR;
  try {
    process.env.PI_CODING_AGENT_DIR = path.join(os.tmpdir(), 'ompt3-custom-agent');
    assert.equal(ompAgentDir(), path.join(os.tmpdir(), 'ompt3-custom-agent'));
    process.env.PI_CODING_AGENT_DIR = 'ompt3-relative-agent';
    assert.equal(ompAgentDir(), path.resolve('ompt3-relative-agent'), 'a relative value is resolved, not passed through');
    delete process.env.PI_CODING_AGENT_DIR;
    assert.equal(ompAgentDir(), path.join(os.homedir(), '.omp', 'agent'));
  } finally {
    if (prev === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prev;
  }
});
