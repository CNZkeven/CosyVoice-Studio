// Backend boot-indicator smoke test over CDP.
//
//   npx vite preview --port 4174 &
//   msedge --headless=new --remote-debugging-port=9225 about:blank &
//   node scripts/boot-smoke.mjs http://localhost:4174/ 9225 ./ui-shots
//
// The renderer has no Electron bridge here, so the boot state machine is driven
// straight through the zustand store (`window.__cosy`) — the same payload shape
// main sends on `server:state`.

import fs from 'node:fs';
import path from 'node:path';

const PAGE_URL = process.argv[2] || 'http://localhost:4174/';
const PORT = process.argv[3] || '9225';
const OUT_DIR = process.argv[4] || path.resolve('ui-shots');

fs.mkdirSync(OUT_DIR, { recursive: true });

const list = await (await fetch(`http://localhost:${PORT}/json/list`)).json();
const target = list.find((t) => t.type === 'page');
if (!target) throw new Error('no page target');

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let nextId = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  }
};

function send(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + JSON.stringify(r.exceptionDetails.exception?.description || ''));
  return r.result.value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(OUT_DIR, name);
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}

const box = `(() => {
  const el = document.querySelector('.boot-card');
  if (!el) return { found: false };
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const ring = el.querySelector('.boot-ring');
  const fg = el.querySelector('.boot-ring-fg');
  return {
    found: true,
    title: el.querySelector('.boot-txt b')?.textContent || '',
    detail: el.querySelector('.boot-txt span')?.textContent || '',
    rect: { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), width: Math.round(r.width) },
    position: cs.position,
    z: cs.zIndex,
    blur: cs.backdropFilter || cs.webkitBackdropFilter || '',
    border: cs.borderColor,
    ringSpin: ring ? ring.getAttribute('class') : '',
    ringStroke: fg ? getComputedStyle(fg).stroke : '',
    buttons: [...el.querySelectorAll('button')].map(b => b.textContent?.trim()),
    blocks: !!document.querySelector('.ovl-mask'),
  };
})()`;

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 920, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: PAGE_URL });
await sleep(2400);

// ---- 1. starting (12 s in) -------------------------------------------------
await evaluate(`(() => {
  const st = window.__cosy.getState();
  if (st.theme === 'dark') st.toggleTheme();
  st.applyServerState({
    running: false, pid: 4242, port: 51701, phase: 'starting',
    startedAt: Date.now() - 12000, hint: '正在加载模型权重…', attempt: 1, elapsedMs: 12000,
  });
  return true;
})()`);
await sleep(500);
const starting = await evaluate(box);
const startingShot = await shot('18-boot-starting.png');

// ---- 2. failed -------------------------------------------------------------
await evaluate(`window.__cosy.getState().applyServerState({
  running: false, pid: null, port: 51701, phase: 'error',
  startedAt: Date.now() - 41000, hint: 'OSError: [WinError 10048] 通常每个套接字地址只允许使用一次', attempt: 3, elapsedMs: 41000,
})`);
await sleep(420);
const failed = await evaluate(box);
const failedShot = await shot('19-boot-failed.png');

// ---- 3. online + model warm-up --------------------------------------------
await evaluate(`(() => {
  const st = window.__cosy.getState();
  st.applyServerState({ running: true, pid: 4242, port: 51701, phase: 'ready', startedAt: Date.now() - 9000, hint: '', attempt: 1, elapsedMs: 9000 });
  window.__cosy.setState({ health: { status: 'ok', model: 'llm.rl.pt', loaded: false, device: 'cuda', warmup: 'loading' } });
  return true;
})()`);
await sleep(420);
const warming = await evaluate(box);
const warmingShot = await shot('20-boot-warming.png');

// ---- 4. ready, then auto-hide ---------------------------------------------
await evaluate(`window.__cosy.setState({ health: { status: 'ok', model: 'llm.rl.pt', loaded: true, device: 'cuda', warmup: 'ready' } })`);
await sleep(420);
const ready = await evaluate(box);
const readyShot = await shot('21-boot-ready.png');
await sleep(1800);
const gone = await evaluate(`!!document.querySelector('.boot-card')`);

// ---- 5. dark theme ---------------------------------------------------------
await evaluate(`(() => {
  const st = window.__cosy.getState();
  if (st.theme !== 'dark') st.toggleTheme();
  st.applyServerState({ running: false, pid: 4242, port: 51701, phase: 'starting', startedAt: Date.now() - 4000, hint: '正在初始化推理运行时…', attempt: 1, elapsedMs: 4000 });
  return true;
})()`);
await sleep(500);
const dark = await evaluate(box);
const darkShot = await shot('22-boot-dark.png');

await evaluate(`(() => { const st = window.__cosy.getState(); st.applyServerState({ running: false, pid: null, port: 51701, phase: 'stopped', startedAt: null, hint: '', attempt: 0, elapsedMs: 0 }); if (st.theme === 'dark') st.toggleTheme(); return true; })()`);

// ---- 6. settings page shows the booting panel, not the red failure block ---
await evaluate(`(() => {
  const st = window.__cosy.getState();
  st.setView('settings');
  st.applyServerState({ running: false, pid: 4242, port: 51701, phase: 'starting', startedAt: Date.now() - 33000, hint: '正在加载模型权重…', attempt: 1, elapsedMs: 33000 });
  return true;
})()`);
await sleep(700);
const settingsBoot = await evaluate(`(() => {
  const panel = document.querySelector('.st-boot');
  return {
    found: !!panel,
    text: panel?.textContent?.replace(/\\s+/g, ' ').trim().slice(0, 160) || '',
    redBlock: !!document.querySelector('.st-diag'),
    dot: document.querySelector('.sys-row .cs-dot-warn') ? 'warn' : '',
  };
})()`);
const settingsShot = await shot('23-boot-settings.png');
await evaluate(`(() => { const st = window.__cosy.getState(); st.setView('square'); st.applyServerState({ running: false, pid: null, port: 51701, phase: 'stopped', startedAt: null, hint: '', attempt: 0, elapsedMs: 0 }); return true; })()`);

const problems = [];
if (!starting.found) problems.push('boot card missing while starting');
if (!/启动/.test(starting.title)) problems.push('title is not 启动中: ' + starting.title);
if (!/启动中/.test(starting.title) && !/正在启动/.test(starting.title)) problems.push('unexpected starting title: ' + starting.title);
if (!/12|已等待/.test(starting.detail)) problems.push('elapsed not shown: ' + starting.detail);
if (!/spin/.test(starting.ringSpin)) problems.push('ring is not spinning');
if (!/blur/.test(starting.blur)) problems.push('no backdrop blur: ' + starting.blur);
if (starting.position !== 'fixed') problems.push('card is not fixed: ' + starting.position);
if (starting.blocks) problems.push('boot card is blocking the UI with a full mask');
if (!failed.found || !/没能启动|失败/.test(failed.title)) problems.push('failed state not rendered: ' + failed.title);
if (failed.buttons.join('/') !== '重试/打开日志') problems.push('retry buttons wrong: ' + failed.buttons.join('/'));
if (!warming.found || !/预热/.test(warming.title)) problems.push('warm-up state not rendered: ' + warming.title);
if (!ready.found || !/就绪/.test(ready.title)) problems.push('ready state not rendered: ' + ready.title);
if (gone) problems.push('card did not auto-hide after ready');
if (dark.title !== starting.title) problems.push('dark card differs: ' + dark.title);
if (!settingsBoot.found) problems.push('settings boot panel missing');
if (!/后端正在启动/.test(settingsBoot.text)) problems.push('settings boot panel copy wrong: ' + settingsBoot.text);
if (settingsBoot.redBlock) problems.push('settings still shows the red failure block while booting');
if (settingsBoot.dot !== 'warn') problems.push('backend status dot is not amber while booting');

console.log(JSON.stringify({ starting, failed, warming, ready, hidden: !gone, dark, settingsBoot, problems, shots: [startingShot, failedShot, warmingShot, readyShot, darkShot, settingsShot] }, null, 2));
ws.close();
process.exit(problems.length ? 1 : 0);
