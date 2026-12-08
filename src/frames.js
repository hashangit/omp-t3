'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * True when `line` carries `"field":<value>` in either JSON spacing. A cheap
 * pre-filter only: a consumer confirms a frame by parsing it before consuming
 * it, because the same text can appear inside a string field.
 */
function frameHas(line, field, value) {
  const compact = `"${field}":${JSON.stringify(value)}`;
  const spaced = `"${field}": ${JSON.stringify(value)}`;
  return line.includes(compact) || line.includes(spaced);
}

/**
 * The request id of a JSON line with its original JSON type, so an answer can
 * echo it unchanged. Undefined when the line has none or is not JSON.
 */
function requestIdOf(line) {
  try {
    return JSON.parse(line).id;
  } catch {
    const m = /"id"\s*:\s*("([^"]+)"|(\d+))/.exec(line);
    if (!m) return undefined;
    return m[2] !== undefined ? m[2] : Number(m[3]);
  }
}

/** Drops a leading `provider/` from a model id, however often it repeats. */
function stripProviderPrefix(id, provider) {
  const prefix = `${provider}/`;
  while (id.startsWith(prefix) && id.length > prefix.length) id = id.slice(prefix.length);
  return id;
}

/**
 * Writes `data` to `file` through a temp file and a rename, so a concurrent
 * reader never sees a torn file. The caller creates the directory and decides
 * what a failure means.
 */
function atomicWriteFileSync(file, data) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/**
 * omp's agent directory: an inherited PI_CODING_AGENT_DIR, else ~/.omp/agent,
 * always absolute. Every place that names that directory goes through here,
 * so a directory set by the launcher's environment is used consistently.
 * Resolving a relative value keeps the session symlink, which is read from
 * another directory, pointing at the place omp uses.
 */
function ompAgentDir() {
  return path.resolve(process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), '.omp', 'agent'));
}

module.exports = { frameHas, requestIdOf, stripProviderPrefix, atomicWriteFileSync, ompAgentDir };
