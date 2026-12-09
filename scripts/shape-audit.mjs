// Shape audit — enforces the M3 shape scale across every page over CDP.
//
//   npx vite preview --port 4174 &
//   msedge --headless=new --remote-debugging-port=9226 about:blank &
//   node scripts/shape-audit.mjs http://localhost:4174/ 9226
//
// A design language only stays a language if it is checked. This walks every
// view, reads the four computed corners of every element and fails when a
// radius shows up that is not one of the roles documented in styles.css:
//
//   full 999  buttons, icon buttons, search bars, switches, thumbs, avatars
//   xl    28  dialogs, drawer, toast, hero cards
//   md    12  cards, panels, sections, text areas, popovers, empty states
//   sm     8  chips, tags, badges, selects, inputs, list rows, thumbnails
//   bar    2  progress / waveform / meter bars
//
// Two more rules: an element may not mix radii between its own corners, and a
// pill may not be authored as 50% (same pixels, different vocabulary).

import fs from 'node:fs';
import path from 'node:path';

const PAGE_URL = process.argv[2] || 'http://localhost:4174/';
const PORT = process.argv[3] || '9226';
const REPORT = process.argv[4] || '';

const ALLOWED = new Set(['2px', '8px', '12px', '28px', '999px']);
const ROLE = { '2px': 'bar', '8px': 'sm', '12px': 'md', '28px': 'xl', '999px': 'full' };

// deliberate exceptions, with the reason they exist
const EXEMPT = [
  // the side drawer only rounds the edge that faces the page
  { sel: '.cs-drawer', why: 'side sheet: 28 0 0 28' },
  // the canvas shimmer strips are decorative slivers, not controls
  { sel: '.cs-wave i', why: 'waveform sliver' },
];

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
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
};
async function evaluate(expression, userGesture = false) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: PAGE_URL });
await sleep(2600);

const VIEWS = ['square', 'synth', 'stream', 'clone', 'history', 'settings'];
const report = {};
const problems = [];

for (const view of VIEWS) {
  await evaluate(`window.__cosy.getState().setView('${view}'); null`, true);
  await sleep(450);
  const rows = await evaluate(`(() => {
    const prettify = (el) => {
      const cls = typeof el.className === 'string' ? el.className.trim().split(/\\s+/).filter(Boolean) : [];
      const tag = el.tagName.toLowerCase();
      return cls.length ? '.' + cls.slice(0, 2).join('.') : tag;
    };
    const out = [];
    document.querySelectorAll('#app *').forEach((el) => {
      const cs = getComputedStyle(el);
      const corners = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius];
      if (corners.every((v) => v === '0px')) return;
      out.push({ el: prettify(el), corners, text: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24) });
    });
    return out;
  })()`);

  const distinct = new Map();
  for (const r of rows) {
    const key = r.corners.join(' ');
    distinct.set(key, (distinct.get(key) || 0) + 1);
  }
  report[view] = { distinct: [...distinct.entries()].sort((a, b) => b[1] - a[1]), outliers: [] };

  for (const r of rows) {
    if (EXEMPT.some((e) => r.el.startsWith(e.sel))) continue;
    const uniq = [...new Set(r.corners)];
    if (uniq.length > 1) {
      report[view].outliers.push({ el: r.el, corners: r.corners, why: 'mixed corners' });
      continue;
    }
    for (const v of uniq) {
      if (!ALLOWED.has(v)) report[view].outliers.push({ el: r.el, corners: r.corners, why: 'off-scale: ' + v + ' (' + r.text + ')' });
    }
  }
  for (const o of report[view].outliers) problems.push(`${view} ${o.el} -> ${o.corners.join(' ')} ${o.why}`);
}

console.log(JSON.stringify(report, null, 2));

if (problems.length) {
  console.error('\nshape: ' + problems.length + ' element(s) outside the M3 shape scale');
  for (const p of problems.slice(0, 20)) console.error('  ' + p);
  console.error('  allowed: ' + [...ALLOWED].join(' / ') + '  (roles in styles.css, "shape" block)');
} else {
  const all = new Set();
  for (const v of Object.values(report)) for (const [key] of v.distinct) all.add(key);
  console.log('\nshape: clean — ' + [...all].join(' / '));
}

if (REPORT) {
  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
}

ws.close();
process.exit(problems.length ? 1 : 0);
