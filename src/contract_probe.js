'use strict';

const { spawn } = require('node:child_process');

// T3 Code drops RPC frames at 1 MiB, so a models answer at or beyond that
// size would vanish mid-initialization even though omp produced it.
const FRAME_LIMIT_BYTES = 1024 * 1024;
// Pi's source enum for slash commands; anything else means the catalog was
// not projected onto the shape T3 Code's menus understand.
const COMMAND_SOURCES = ['extension', 'prompt', 'skill'];
const PROBE_IDS = {
  commands: 'ompt3-probe-1',
  state: 'ompt3-probe-2',
  models: 'ompt3-probe-3'
};
const CHECK_NAMES = [
  'ready frame',
  'subagent subscription accepted',
  'get_commands answer',
  'get_state answer',
  'get_available_models answer',
  'shutdown on stdin EOF'
];

function cleanDetail(text) {
  return String(text).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
}

function describeExit(code, signal) {
  return signal ? `exit signal ${signal}` : `exit code ${code}`;
}

/**
 * Drives the launcher the way T3 Code does, over its stdin and stdout, and
 * checks each RPC promise the bridge makes to T3 Code. Makes no model call.
 * @param {{ launcherPath: string, timeoutMs?: number, env?: object, spawn?: Function }} options
 *   `spawn` defaults to child_process.spawn and is replaced in tests.
 * @returns {Promise<Array<{ name: string, ok: boolean, detail: string }>>}
 */
async function probeContract(options) {
  const timeoutMs = typeof options.timeoutMs === 'number' && options.timeoutMs > 0
    ? options.timeoutMs
    : 30000;
  const spawnFn = options.spawn || spawn;
  const childEnv = { ...process.env, ...options.env };
  // One budget for the whole run: once it is spent every remaining wait fails
  // at once, so a broken launcher cannot turn into timeoutMs x checks time.
  const deadline = Date.now() + timeoutMs;

  const results = [];
  const record = (index, ok, detail) => {
    results.push({ name: CHECK_NAMES[index], ok, detail });
  };

  let child = null;
  let spawnError = null;
  let exitInfo = null;
  let stderr = '';
  const frames = [];
  const waiters = [];

  const flushWaiters = () => {
    // A launcher that cannot produce more frames must not hold waiters until
    // their timers expire; the checks then report the exit instead.
    for (const waiter of waiters.splice(0)) waiter.resolve({ reason: 'closed' });
  };

  const onFrameLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line) return;
    let frame;
    try {
      frame = JSON.parse(line);
    } catch {
      // Launcher banners and other non-JSON stdout are skipped, not fatal.
      return;
    }
    if (!frame || typeof frame !== 'object') return;
    const entry = { frame, line };
    const index = waiters.findIndex((waiter) => waiter.pred(entry));
    if (index >= 0) waiters.splice(index, 1)[0].resolve({ entry });
    else frames.push(entry);
  };

  const waitFor = (pred) => {
    const index = frames.findIndex((entry) => pred(entry));
    if (index >= 0) return Promise.resolve({ entry: frames.splice(index, 1)[0] });
    if (spawnError) return Promise.resolve({ reason: 'closed' });
    if (exitInfo) return Promise.resolve({ reason: 'closed' });
    const bound = Math.min(timeoutMs, deadline - Date.now());
    if (bound <= 0) return Promise.resolve({ reason: 'timeout', ms: 0 });
    return new Promise((resolve) => {
      let waiter;
      const timer = setTimeout(() => {
        const at = waiters.indexOf(waiter);
        if (at >= 0) waiters.splice(at, 1);
        resolve({ reason: 'timeout', ms: bound });
      }, bound);
      waiter = {
        pred,
        resolve: (outcome) => {
          clearTimeout(timer);
          resolve(outcome.entry ? outcome : { reason: 'closed' });
        }
      };
      waiters.push(waiter);
    });
  };

  const waitFailureBase = (outcome) => {
    if (spawnError) return spawnError.message;
    if (outcome.reason === 'closed' && exitInfo) return describeExit(exitInfo.code, exitInfo.signal);
    return `timed out after ${outcome.ms > 0 ? outcome.ms : timeoutMs} ms`;
  };

  const fail = (index, base) => {
    const firstStderr = stderr.split('\n').map((line) => line.trim()).find((line) => line);
    record(index, false, firstStderr ? `${base} (stderr: ${cleanDetail(firstStderr)})` : base);
  };

  const sendRequest = (id, type) => {
    try {
      child.stdin.write(JSON.stringify({ id, type }) + '\n');
    } catch {
      // A launcher that died mid-run reports its exit through the waits.
    }
  };

  const applyExit = (index, info) => {
    const base = describeExit(info.code, info.signal);
    if (info.code === 0 && !info.signal) record(index, true, base);
    else fail(index, base);
  };

  try {
    try {
      child = spawnFn(process.execPath, [options.launcherPath, '--mode', 'rpc', '--no-session'], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: childEnv
      });
    } catch (err) {
      spawnError = err;
    }

    if (child) {
      child.stdin.once('error', () => {
        // Ending stdin on a launcher that already died raises EPIPE; the
        // exit is reported through the checks, not through a crash here.
      });
      let buffered = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        buffered += chunk;
        let newline;
        while ((newline = buffered.indexOf('\n')) >= 0) {
          onFrameLine(buffered.slice(0, newline));
          buffered = buffered.slice(newline + 1);
        }
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk).slice(-2000);
      });
      child.once('error', (err) => {
        if (!spawnError) spawnError = err;
        flushWaiters();
      });
      child.once('close', (code, signal) => {
        exitInfo = { code, signal };
        flushWaiters();
      });
    }

    let ready = null;
    let readyFailure = null;
    if (!child || spawnError) {
      readyFailure = spawnError ? spawnError.message : 'launcher could not be spawned';
      fail(0, readyFailure);
    } else {
      const outcome = await waitFor((entry) => entry.frame.type === 'ready');
      ready = outcome.entry || null;
      if (!ready) {
        readyFailure = waitFailureBase(outcome);
        fail(0, readyFailure);
      } else if (typeof ready.frame.protocolVersion !== 'number') {
        readyFailure = 'ready frame has no numeric protocolVersion';
        fail(0, readyFailure);
      } else {
        record(0, true, `protocolVersion ${ready.frame.protocolVersion}`);
      }
    }

    if (!ready) {
      // Without a ready frame the subscription cannot be granted and the
      // requests would go nowhere; report the same root cause and move on.
      for (const index of [1, 2, 3, 4]) fail(index, readyFailure);
    } else {
      const subOutcome = await waitFor((entry) =>
        entry.frame.type === 'response' && entry.frame.command === 'set_subagent_subscription');
      if (!subOutcome.entry) fail(1, waitFailureBase(subOutcome));
      else if (subOutcome.entry.frame.success !== true) fail(1, 'subscription response reports success !== true');
      else record(1, true, 'accepted');

      // Requests go out back to back, like T3 Code's initialization burst;
      // answers are matched by id because other frames interleave.
      sendRequest(PROBE_IDS.commands, 'get_commands');
      sendRequest(PROBE_IDS.state, 'get_state');
      sendRequest(PROBE_IDS.models, 'get_available_models');

      const cmdOutcome = await waitFor((entry) =>
        entry.frame.type === 'response' && entry.frame.id === PROBE_IDS.commands);
      if (!cmdOutcome.entry) fail(2, waitFailureBase(cmdOutcome));
      else {
        const frame = cmdOutcome.entry.frame;
        const commands = frame.data && Array.isArray(frame.data.commands) ? frame.data.commands : null;
        if (frame.success !== true) fail(2, 'get_commands answer reports success !== true');
        else if (!commands || commands.length === 0) fail(2, 'get_commands answer has an empty commands list');
        else {
          const bad = commands.find((cmd) => !cmd || !COMMAND_SOURCES.includes(cmd.source));
          if (bad) {
            const source = bad.source === undefined ? 'missing' : JSON.stringify(bad.source);
            fail(2, `command source ${source} is not one of extension, prompt, skill`);
          } else {
            record(2, true, `${commands.length} commands`);
          }
        }
      }

      const stateOutcome = await waitFor((entry) =>
        entry.frame.type === 'response' && entry.frame.id === PROBE_IDS.state);
      if (!stateOutcome.entry) fail(3, waitFailureBase(stateOutcome));
      else {
        const frame = stateOutcome.entry.frame;
        if (frame.success !== true) fail(3, 'get_state answer reports success !== true');
        else if (!frame.data || typeof frame.data !== 'object') fail(3, 'get_state answer has no data object');
        else {
          const missing =
            typeof frame.data.isStreaming !== 'boolean' ? 'isStreaming'
              : typeof frame.data.isCompacting !== 'boolean' ? 'isCompacting'
                : typeof frame.data.queuedMessageCount !== 'number' ? 'queuedMessageCount'
                  : typeof frame.data.pendingMessageCount !== 'number' ? 'pendingMessageCount'
                    : null;
          if (missing) fail(3, `get_state data is missing ${missing}`);
          else record(3, true, 'settle probe fields present');
        }
      }

      const modelsOutcome = await waitFor((entry) =>
        entry.frame.type === 'response' && entry.frame.id === PROBE_IDS.models);
      if (!modelsOutcome.entry) fail(4, waitFailureBase(modelsOutcome));
      else {
        const { frame, line } = modelsOutcome.entry;
        const bytes = Buffer.byteLength(line, 'utf8');
        const models = Array.isArray(frame.models) && frame.models.length > 0
          ? frame.models
            : frame.data && Array.isArray(frame.data.models) ? frame.data.models : null;
        if (frame.success === false) fail(4, 'get_available_models answer reports success false');
        else if (!models || models.length === 0) fail(4, 'get_available_models answer has no models list');
        else if (bytes >= FRAME_LIMIT_BYTES) fail(4, `models answer is ${bytes} bytes, past T3 Code's ${FRAME_LIMIT_BYTES}-byte frame limit`);
        else record(4, true, `${models.length} models, ${(bytes / 1024).toFixed(1)} KB`);
      }
    }

    // Check 6 always ends stdin, exactly as a T3 Code teardown would.
    if (child) {
      try {
        child.stdin.end();
      } catch {
        // Already gone.
      }
    }
    if (spawnError) fail(5, spawnError.message);
    else if (exitInfo) applyExit(5, exitInfo);
    else {
      const bound = Math.min(timeoutMs, deadline - Date.now());
      const outcome = await new Promise((resolve) => {
        if (!child || bound <= 0) {
          resolve(null);
          return;
        }
        const onClose = (code, signal) => {
          clearTimeout(timer);
          resolve({ code, signal });
        };
        const timer = setTimeout(() => {
          child.removeListener('close', onClose);
          resolve(null);
        }, bound);
        child.once('close', onClose);
      });
      if (!outcome) fail(5, `timed out after ${Math.max(bound, 0)} ms`);
      else applyExit(5, outcome);
    }
  } catch (unexpected) {
    // probeContract is a diagnostic: an internal error must still resolve a
    // complete result array rather than take the caller down with it.
    while (results.length < CHECK_NAMES.length) {
      fail(results.length, unexpected && unexpected.message ? unexpected.message : String(unexpected));
    }
  } finally {
    if (child) {
      await new Promise((resolve) => {
        if (exitInfo) {
          resolve();
          return;
        }
        try {
          child.stdin.end();
        } catch {
          // Already gone.
        }
        const escalate = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // Already gone.
          }
        }, 3000);
        const finish = () => {
          clearTimeout(escalate);
          resolve();
        };
        child.once('close', finish);
        try {
          child.kill('SIGTERM');
        } catch {
          // Already gone.
        }
      });
    }
  }

  return results;
}

module.exports = { probeContract };
