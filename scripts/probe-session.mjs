// Probe: session restore. Set voice/text/chips, wait past the debounce write,
// reload, then confirm the store comes back with the same values.
const PAGE_URL = process.argv[2] || 'http://localhost:4174/';
const PORT = process.argv[3] || '9227';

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
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + JSON.stringify(r.exceptionDetails.exception?.description || ''));
  return r.result.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 920, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: PAGE_URL });
await sleep(2400);

// seed voices (use a REAL bundled voice id — a fake id would legitimately fall
// back to voices[0] on reload), then user picks a non-default voice + types
await evaluate(`(() => {
  const st = window.__cosy;
  st.setState({
    serverOnline: true,
    voices: [
      { id: 'yue', name: '粤语女', tags: ['女'], hue: 18, art: 'bars' },
      { id: 'em2', name: '英文男2', tags: ['男'], hue: 210, art: 'rings' },
    ],
    currentVoiceId: 'yue',
  });
  st.getState().selectVoice('em2');
  st.getState().setText('你好，这是会话恢复测试。');
  st.getState().setCustomInstruct('温柔一点');
  // start from a clean slate: the previous probe run's chips were already
  // restored by the session-restore feature itself (which is the point).
  st.setState({ chips: [] });
  st.getState().toggleChip('开心', '语气');
  return 'seeded';
})()`, true);
await sleep(700); // debounce is 300ms

const saved = await evaluate(`localStorage.getItem('cosy-session')`);
console.log('saved =', saved);

// reload → fresh store must pick the session back up
await send('Page.navigate', { url: PAGE_URL });
await sleep(2400);

const after = await evaluate(`(() => {
  const s = window.__cosy.getState();
  return {
    voiceId: s.currentVoiceId,
    text: s.text,
    chips: s.chips,
    customInstruct: s.customInstruct,
  };
})()`);
console.log('after reload =', JSON.stringify(after));

const ok = after.voiceId === 'em2' && after.text.includes('会话恢复测试')
  && after.chips.includes('开心') && after.customInstruct === '温柔一点';
console.log(ok ? 'PASS: session restored' : 'FAIL: session not restored');
process.exit(ok ? 0 : 1);
