// Settings > 离线诊断块 visual check (no Electron bridge in the browser, so the
// panel renders with its fallback copy — enough to validate layout/contrast).
//
//   npx vite preview --port 4173 &
//   msedge --headless=new --remote-debugging-port=9224 about:blank &
//   node scripts/diag-smoke.mjs http://localhost:4173/ 9224 ./ui-shots
import fs from 'node:fs';
import path from 'node:path';

const PAGE_URL = process.argv[2] || 'http://localhost:4173/';
const PORT = process.argv[3] || '9224';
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
const send = (method, params = {}) => {
  const id = ++nextId;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
};
async function evaluate(expression, userGesture = false) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture });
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

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: PAGE_URL });
await sleep(2200);

// open 设置
await evaluate(`(() => {
  const items = [...document.querySelectorAll('.side-nav-item, nav a, aside *')];
  const el = items.find((n) => (n.textContent || '').trim() === '设置');
  if (el) el.click();
  return !!el;
})()`, true);
await sleep(900);

const info = await evaluate(`(() => {
  const diag = document.querySelector('.st-diag');
  const err = document.querySelector('.st-diag-err');
  const btns = [...document.querySelectorAll('.st-diag-actions button')].map((b) => b.textContent.trim());
  const cs = err ? getComputedStyle(err) : null;
  return {
    present: !!diag,
    errText: err?.textContent?.slice(0, 120) || '',
    buttons: btns,
    errFontSize: cs?.fontSize || '',
    blockBorder: diag ? getComputedStyle(diag).borderTopColor : '',
  };
})()`);

const lightShot = await shot('16-diag-light.png');

await evaluate(`(() => { document.querySelector('#app')?.setAttribute('data-theme', 'dark'); return true; })()`);
await sleep(600);
const darkInfo = await evaluate(`(() => {
  const b = document.querySelector('.st-diag-head b');
  const err = document.querySelector('.st-diag-err');
  return {
    titleColor: b ? getComputedStyle(b).color : '',
    errColor: err ? getComputedStyle(err).color : '',
    errBg: err ? getComputedStyle(err).backgroundColor : '',
  };
})()`);
const darkShot = await shot('17-diag-dark.png');

console.log(JSON.stringify({ info, darkInfo, shots: [lightShot, darkShot] }, null, 2));
ws.close();
