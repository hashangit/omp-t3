'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

// Exercise the installed CLI boundary, including validation, fallback and launch.
async function runLauncher(t, scenario, args = [], env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ompt3-launch-'));
  const log = path.join(dir, 'launches.jsonl');
  const fake = path.join(dir, 'omp');
  fs.writeFileSync(fake, `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('omp/18.12.6'); process.exit(0); }
if (args[0] === 'models') { console.log('[]'); process.exit(0); }
fs.appendFileSync(process.env.LAUNCH_LOG, JSON.stringify(args)+'\\n');
fs.appendFileSync(process.env.LAUNCH_LOG+'.agentdir', (process.env.PI_CODING_AGENT_DIR||'')+'\\n');
fs.appendFileSync(process.env.LAUNCH_LOG+'.pids',process.pid+'\\n');
const idx=args.indexOf('--tools');
const list=idx<0 ? args.find(a=>a.startsWith('--tools='))?.slice(8) : args[idx+1];
const names=list===undefined ? [] : list.split(',');
const scenario=process.env.SCENARIO;
const bad=scenario==='all' ? names : names.filter(n=>n==='missing'||(['single','slow','late-rejection','plural'].includes(scenario)&&n==='lsp')||(scenario==='plural'&&n==='find'));
if (bad.length) {
 const reject=()=>{console.error('Error: Unknown tool'+(bad.length===1?'':'s')+' in --tools: '+bad.join(', ')+'.'); process.exit(2);};
 if(scenario==='late-rejection') {setTimeout(reject,1100); return;}
 reject();
}
if (process.env.SCENARIO==='failure') { console.error('Unrelated startup failure'); process.exit(2); }
if (process.env.SCENARIO==='early-exit') process.exit(0);
if (scenario==='interrupt') {setInterval(()=>{},1000); return;}
setTimeout(()=>console.log(JSON.stringify({type:'ready',protocolVersion:1})), process.env.SCENARIO==='slow' ? 1100 : 10);
setInterval(()=>{},1000);
`);
  fs.chmodSync(fake, scenario==='non-executable' ? 0o644 : 0o755);
  const child = spawn(process.execPath, [path.resolve('bin/omp-t3'), '--mode', 'rpc', ...args], {
    detached: true,
    env: {...process.env, OMP_PATH: fake, OMPT3_DELEGATE_TASKS: '1', OMPT3_MAX_SUBAGENTS:'',
      LAUNCH_LOG:log, SCENARIO:scenario, ...env},
    stdio: ['pipe','pipe','pipe']
  });
  let stdout='', stderr='';
  child.stdout.on('data', d=>{stdout+=d;});
  child.stderr.on('data', d=>{stderr+=d;});
  // A dead launcher's pid can be recycled as a pgid; signalling it then hits
  // strangers (EPERM). Only signal a group whose child is still running.
  let exitedAlready = false;
  child.once('exit', () => { exitedAlready = true; });
  const exited = new Promise(resolve=>child.once('close', code=>resolve(code)));
  const killOwnGroup = ()=>{if (exitedAlready) return; try {process.kill(-child.pid,'SIGKILL');} catch(err) {if(err.code!=='ESRCH') throw err;}};
  t.after(async()=>{killOwnGroup(); await exited; fs.rmSync(dir,{recursive:true,force:true});});
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Launcher timed out: '+stderr)),7000);
    if (scenario==='interrupt') setTimeout(()=>child.kill('SIGTERM'),500);
    const check=()=>{if(stdout.includes('"type":"ready"')){clearTimeout(timer);resolve();}};
    child.stdout.on('data',check);
    child.once('close',()=>{clearTimeout(timer);resolve();});
  });
  killOwnGroup();
  await exited;
  const launches=fs.existsSync(log) ? fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse) : [];
  const pids=fs.existsSync(log+'.pids') ? fs.readFileSync(log+'.pids','utf8').trim().split('\n').map(Number) : [];
  const agentDirs=fs.existsSync(log+'.agentdir') ? fs.readFileSync(log+'.agentdir','utf8').trim().split('\n') : [];
  return {stdout,stderr,launches,pids,agentDirs};
}

function tools(args) {const idx=args.indexOf('--tools'); return idx<0 ? undefined : args[idx+1];}

test('launcher prunes one rejected built-in and preserves user prompt on launch', async t=>{
  const result=await runLauncher(t,'single',['--append-system-prompt','USER RULE']);
  assert.match(result.stdout,/"type":"ready"/);
  const final=result.launches.at(-1);
  assert.ok(tools(final), 'enforced list must survive singular rejection');
  assert.ok(!tools(final).split(',').includes('lsp'));
  assert.ok(!tools(final).split(',').includes('task'));
  assert.ok(final.some(a=>a.includes('USER RULE')));
  assert.doesNotMatch(result.stderr,/degraded/);
});

test('launcher falls back to original user arguments when every built-in is rejected', async t=>{
  const result=await runLauncher(t,'all',['--append-system-prompt=USER RULE']);
  assert.match(result.stdout,/"type":"ready"/);
  const final=result.launches.at(-1);
  assert.equal(tools(final),undefined,'empty enforced list must never launch');
  assert.ok(final.some(arg => arg.startsWith('--append-system-prompt=USER RULE\n\n') && arg.includes('Subagent model policy')));
  assert.ok(final.includes('--extension'));
  assert.ok(!final.some(a=>a.includes('Delegation policy')));
  assert.match(result.stderr,/degraded/);
});

for (const flags of [['--tools','read,missing'],['--tools=read,missing']]) {
 test('launcher preserves explicit tool flags without probing '+flags[0], async t=>{
  const result=await runLauncher(t,'single',[...flags,'--append-system-prompt','USER RULE']);
  assert.equal(result.launches.length,1,'user-selected tools must not be probed or pruned');
  assert.ok(flags.every(flag=>result.launches[0].includes(flag)));
  assert.ok(result.launches[0].some(arg => arg.startsWith('USER RULE\n\n') && arg.includes('Subagent model policy')));
  assert.doesNotMatch(result.stderr,/degraded/);
 });
}

test('launcher waits for ready before launching when validation takes more than 900ms',async t=>{
 const result=await runLauncher(t,'slow');
 assert.match(result.stdout,/"type":"ready"/);
 assert.equal(result.launches.length,3,'one rejected probe, one ready probe, one launch');
 assert.ok(tools(result.launches.at(-1)));
});

test('launcher treats exit zero without ready as failed validation',async t=>{
 const result=await runLauncher(t,'early-exit');
 assert.match(result.stderr,/degraded/);
 assert.equal(tools(result.launches.at(-1)),undefined);
});


test('launcher catches a validation failure arriving after the old 900ms cutoff', async t=>{
 const result=await runLauncher(t,'late-rejection');
 assert.match(result.stdout,/"type":"ready"/);
 assert.equal(result.launches.length,3);
 assert.ok(!tools(result.launches.at(-1)).split(',').includes('lsp'));
});

test('launcher prunes multiple rejected built-ins', async t=>{
 const result=await runLauncher(t,'plural');
 assert.match(result.stdout,/"type":"ready"/);
 const final=tools(result.launches.at(-1)).split(',');
 assert.ok(!final.includes('lsp')&&!final.includes('find'));
 assert.doesNotMatch(result.stderr,/degraded/);
});

test('launcher reports an unspawnable probe without an unhandled error event',async t=>{
 const result=await runLauncher(t,'non-executable');
 assert.match(result.stderr,/degraded/);
 assert.match(result.stderr,/Failed to spawn omp child process/);
 assert.doesNotMatch(result.stderr,/Unhandled 'error' event/);
});


test('interrupting the launcher during validation terminates only its probe',async t=>{
 const result=await runLauncher(t,'interrupt');
 assert.equal(result.launches.length,1,'interrupted validation must not start a real session');
 assert.equal(result.pids.length,1);
 assert.throws(()=>process.kill(result.pids[0],0),{code:'ESRCH'},'the owned probe must be gone');
});

test('launcher refuses an incompatible T3 bridge instead of starting without the guard', async t => {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ompt3-drift-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const extension=path.join(dir,'pi-t3-mcp-extension.ts');
 fs.writeFileSync(extension,'export default function changedUpstream() {}');
 const result=await runLauncher(t,'single',['--extension',extension]);
 assert.match(result.stderr,/Launch refused: Cannot enforce subagent model policy/);
 assert.doesNotMatch(result.stdout,/"type":"ready"/,'no unguarded final launch');
 assert.equal(result.launches.length,2,'only the rejected and ready validation probes may start');
});

test('launcher refuses malformed model lists before starting OMP', async t => {
 const result=await runLauncher(t,'single',[],{OMPT3_SUBAGENT_ALLOWED_MODELS:'glm-5.3-flash,'});
 assert.equal(result.launches.length,0);
 assert.match(result.stderr,/Launch refused: OMPT3_SUBAGENT_ALLOWED_MODELS/);
});

test('launcher refuses an unwritable policy cache before starting OMP', async t => {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ompt3-cache-failure-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const blocker=path.join(dir,'file');
 fs.writeFileSync(blocker,'block directory creation');
 const result=await runLauncher(t,'single',[],{XDG_CACHE_HOME:blocker});
 assert.equal(result.launches.length,0);
 assert.match(result.stderr,/Launch refused:/);
});

test('clearing both lists and routing opt-out restores stock launch behavior', async t => {
 const result=await runLauncher(t,'single',['--append-system-prompt','USER RULE'],{
   OMPT3_DELEGATE_TASKS:'0',OMPT3_SUBAGENT_ALLOWED_MODELS:'',OMPT3_SUBAGENT_DISALLOWED_MODELS:''
 });
 assert.equal(result.launches.length,1);
 assert.deepEqual(result.launches[0],['--mode','rpc-ui','--append-system-prompt','USER RULE']);
});

// The omp child must use the same agent directory the shim resolved: an
// inherited PI_CODING_AGENT_DIR passes through, without one the child gets
// the default, so sessions and ledger state land in one place.
test('launcher passes PI_CODING_AGENT_DIR through to omp and defaults to ~/.omp/agent',async t=>{
 const custom=fs.mkdtempSync(path.join(os.tmpdir(),'ompt3-agent-dir-'));
 t.after(()=>fs.rmSync(custom,{recursive:true,force:true}));
 const preset=await runLauncher(t,'none',[],{PI_CODING_AGENT_DIR:custom});
 assert.equal(preset.agentDirs.at(-1),custom,'preset value reaches the omp child unchanged');

 const fallback=await runLauncher(t,'none',[],{PI_CODING_AGENT_DIR:''});
 assert.equal(fallback.agentDirs.at(-1),path.join(os.homedir(),'.omp','agent'),'no preset: the default agent dir');
});

// T3 Code 0.1.15 runs thread titles and branch names as
// --mode rpc --no-session --offline --no-extensions --no-tools. omp 19.2.0+
// rejects --extension in such a session, so the shim must inject nothing and
// launch straight through.
test('launcher starts T3 text-generation runs (--no-tools) directly with nothing injected',async t=>{
 const result=await runLauncher(t,'none',['--no-session','--offline','--no-extensions','--no-tools']);
 assert.match(result.stdout,/"type":"ready"/);
 assert.equal(result.launches.length,1,'the policy extension cannot load here, so no probe');
 assert.deepEqual(result.launches[0],['--mode','rpc-ui','--no-session','--no-extensions','--no-tools']);
});

// A fake omp that never reaches ready must turn the --check launch-shape step
// into a failure (exit 1), not a pass. This fake exits like omp 19.2.0+ does
// on a rejected flag combination, so the step fails fast on its stderr line.
test('--check exits 1 with a [FAIL] Launch shape line when omp never reaches ready', async t => {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ompt3-check-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const fake=path.join(dir,'omp');
 fs.writeFileSync(fake,`#!${process.execPath}
const args=process.argv.slice(2);
if (args.includes('--version')) { console.log('omp/18.12.6'); process.exit(0); }
if (args[0]==='models') { console.log('[]'); process.exit(0); }
console.error('Error: simulated startup failure.');
process.exit(2);
`);
 fs.chmodSync(fake,0o755);
 const child=spawn(process.execPath,[path.resolve('bin/omp-t3'),'--check'],{
  env:{...process.env,OMP_PATH:fake,OMPT3_DELEGATE_TASKS:'1',OMPT3_MAX_SUBAGENTS:''},
  stdio:['pipe','pipe','pipe']
 });
 let stdout='',stderr='';
 child.stdout.on('data',d=>{stdout+=d;});
 child.stderr.on('data',d=>{stderr+=d;});
 const code=await new Promise(resolve=>child.once('close',resolve));
 assert.equal(code,1,'a never-ready omp must fail --check. stdout: '+stdout);
 assert.match(stderr,/\[FAIL\] Launch shape "--mode rpc --no-session --offline --no-extensions --no-tools": /);
 assert.match(stderr,/\[FAIL\] Launch shape "--mode rpc --no-session": /);
 assert.doesNotMatch(stderr,/\[PASS\] Launch shape/);
 assert.doesNotMatch(stdout,/\[PASS\] Launch shape/);
 assert.match(stderr,/\[FAIL\] Contract: ready frame/,'the RPC contract probe runs after the launch shapes');
 assert.doesNotMatch(stdout,/\[PASS\] Contract/);
});
