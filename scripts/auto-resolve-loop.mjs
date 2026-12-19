import fs from 'fs';
import path from 'path';
import { spawn, spawnSync } from 'child_process';

const root = process.cwd();
const tasksFile = path.join(root, 'TAREAS_PENDIENTES_PARA_IA.md');
const outPrompt = path.join(root, 'NEXT_AUTO_PROMPT.md');
const stateFile = path.join(root, '.handoff-state.json');
const maxRounds = 2;

function readText(p){ try { return fs.readFileSync(p,'utf8'); } catch { return ''; } }
function writeJson(p,v){ fs.writeFileSync(p, JSON.stringify(v,null,2)); }
function hasPending(text){ return /^\s*-\s*\[!\]/m.test(text); }

const tasks = readText(tasksFile);
if (!tasks || !hasPending(tasks)) {
  console.log('NO_PENDING');
  process.exit(0);
}

let state = { rounds: 0, date: new Date().toISOString().slice(0,10) };
try { state = JSON.parse(readText(stateFile) || '{}'); } catch {}
const today = new Date().toISOString().slice(0,10);
if (state.date !== today) state = { rounds: 0, date: today };
if ((state.rounds || 0) >= maxRounds) {
  console.log('MAX_ROUNDS_REACHED');
  process.exit(0);
}
state.rounds = (state.rounds || 0) + 1;
writeJson(stateFile, state);

async function waitForCdp(url, timeoutMs=15000){
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url + '/json/version');
      if (r.ok) return true;
    } catch {}
    await new Promise(r=>setTimeout(r,500));
  }
  return false;
}

async function ensureBrowser(){
  if (await waitForCdp('http://127.0.0.1:9222', 1500)) return true;
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe'
  ].filter(p=>fs.existsSync(p));
  if (!candidates.length) return false;
  const exe = candidates[0];
  const userData = path.join(process.env.LOCALAPPDATA || '', 'opencode-cdp-profile');
  spawn(exe, ['--remote-debugging-port=9222', `--user-data-dir=${userData}`], { detached:true, stdio:'ignore' }).unref();
  return waitForCdp('http://127.0.0.1:9222', 20000);
}

function summarizeTasks(text){
  return text.split(/\r?\n/).filter(l=>l.includes('[!]')).slice(0,8).join(' ').slice(0,800);
}

async function run(){
  const ok = await ensureBrowser();
  if (!ok) { console.log('NO_BROWSER_CDP'); process.exit(0); }
  const ver = await (await fetch('http://127.0.0.1:9222/json/version')).json();
  const wsUrl = ver.webSocketDebuggerUrl;
  if (!wsUrl) { console.log('NO_WS_URL'); process.exit(0); }

  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const send = (method, params={}, sessionId) => new Promise((resolve,reject)=>{
    const msg = {id: ++id, method, params};
    if (sessionId) msg.sessionId = sessionId;
    pending.set(msg.id, {resolve,reject});
    ws.send(JSON.stringify(msg));
  });

  const waitMsg = (pred, timeoutMs=60000) => new Promise((resolve,reject)=>{
    const t = setTimeout(()=>{ ws.off('message', on); reject(new Error('timeout')); }, timeoutMs);
    const on = (buf)=>{
      const msg = JSON.parse(buf.toString());
      if (pred(msg)) { clearTimeout(t); ws.off('message', on); resolve(msg); }
    };
    ws.on('message', on);
  });

  ws.on('message', (buf)=>{
    const msg = JSON.parse(buf.toString());
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
    }
  });

  await new Promise((resolve,reject)=>{ ws.once('open', resolve); ws.once('error', reject); });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Runtime.enable', {}, sessionId);
  await send('Page.enable', {}, sessionId);
  const query = 'Devuelve un prompt tecnico completo dentro de un bloque markdown para que OpenCode automatice y resuelva estas tareas pendientes en Windows/PowerShell/Node/Expo/Next.js. ' + summarizeTasks(tasks);
  const url = 'https://www.google.com/search?q=' + encodeURIComponent(query);
  await send('Page.navigate', { url }, sessionId);
  await waitMsg(m => m.method === 'Page.loadEventFired' && m.sessionId === sessionId, 30000).catch(()=>{});

  let last = '';
  let stable = 0;
  for (let i=0;i<40;i++) {
    await new Promise(r=>setTimeout(r,1500));
    const expr = "(() => { const blocks=[...document.querySelectorAll('pre code, code, pre')].map(e=>e.innerText||'').filter(t=>t.includes('```')||t.length>200); return blocks.length?blocks[blocks.length-1]: (document.body?.innerText||'').slice(0,20000); })()";
    const res = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId);
    const text = (res.result && res.result.value) || '';
    if (text && text === last) stable++; else { stable=0; last=text; }
    if (text && stable >= 2) break;
  }

  let prompt = String(last || '').trim();
  const m = prompt.match(/```(?:markdown)?\s*([\s\S]*?)```/i);
  if (m) prompt = m[1].trim();
  if (!prompt) { console.log('NO_PROMPT_EXTRACTED'); ws.close(); process.exit(0); }
  fs.writeFileSync(outPrompt, prompt + '\n', 'utf8');

  const op = spawnSync('powershell', ['-NoProfile','-Command','Get-Command opencode -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source'], {encoding:'utf8'});
  const opencodePath = (op.stdout||'').trim().split(/\r?\n/)[0];
  if (opencodePath) {
    const promptText = fs.readFileSync(outPrompt,'utf8');
    const r = spawnSync(opencodePath, ['run', promptText], { cwd: root, stdio: 'inherit', env: process.env });
    console.log('OPENCODE_EXIT=' + (r.status ?? 0));
  } else {
    console.log('OPENCODE_NOT_FOUND');
  }

  try { await send('Browser.close'); } catch {}
  ws.close();
}

run().catch(e=>{ console.error(String(e&&e.message||e)); process.exit(1); });
