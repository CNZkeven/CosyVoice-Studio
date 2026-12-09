// End-to-end check that a synthesised clip actually survives into the history.
//
// Needs a live backend with the model loaded (the packaged app's own service on
// 51701, or `run-stage-lazy.cmd`). It drives the real WebSocket path, so it is
// the only test that can catch the "history entry is a 44-byte WAV header" bug:
// the PCM frames arrive as binary messages and must all land before 'done'.
//
//   npx vite preview --port 4174 &
//   msedge --headless=new --remote-debugging-port=9226 about:blank &
//   node scripts/audio-e2e-smoke.mjs http://localhost:4174/ 9226
import fs from 'node:fs';
import path from 'node:path';

const PAGE_URL = process.argv[2] || 'http://localhost:4174/';
const PORT = process.argv[3] || '9226';
const OUT_DIR = process.argv[4] || path.resolve('ui-shots');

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
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: PAGE_URL });
await sleep(2600);

const problems = [];
const boot = await evaluate(`(() => {
  const st = window.__cosy.getState();
  return { online: st.serverOnline, voices: st.voices.length, phase: st.serverPhase, backend: st.health?.status || '' };
})()`);
if (!boot.online) problems.push('backend not reachable from the renderer: ' + JSON.stringify(boot));
if (boot.voices === 0) problems.push('no voices loaded');

if (!problems.length) {
  const started = await evaluate(`(async () => {
    const st = window.__cosy.getState();
    st.setView('synth');
    st.setText('这是一段用来验证历史播放的短句。');
    const before = st.history.length;
    void window.__cosy.getState().generate();
    return { before, voice: window.__cosy.getState().currentVoiceId };
  })()`, true);

  const deadline = Date.now() + 90000;
  let after = started.before;
  while (Date.now() < deadline) {
    await sleep(500);
    after = await evaluate('window.__cosy.getState().history.length');
    if (after > started.before) break;
    const status = await evaluate('window.__cosy.getState().status');
    if (status === 'idle') break;
  }

  if (after <= started.before) {
    problems.push('synthesis never reached the history (status=' + await evaluate('window.__cosy.getState().status') + ')');
  } else {
    const clip = await evaluate(`(() => {
      const h = window.__cosy.getState().history[0];
      return { id: h.id, size: h.audio ? h.audio.size : 0, duration: h.duration, voice: h.voiceId };
    })()`);
    const head = await evaluate(`(async () => {
      const h = window.__cosy.getState().history[0];
      const buf = new Uint8Array(await h.audio.slice(0, 12).arrayBuffer());
      return Array.from(buf).map((b) => String.fromCharCode(b)).join('');
    })()`);
    if (clip.size <= 44) problems.push('history clip is header-only: ' + JSON.stringify(clip));
    if (clip.size < 10000) problems.push('history clip is suspiciously small: ' + clip.size);
    if (!head.startsWith('RIFF')) problems.push('clip is not a RIFF/WAVE file: ' + JSON.stringify(head));

    // replay it through the same <audio> element the drawer uses
    await evaluate(`window.__cosy.getState().toggleHistoryPlay(${JSON.stringify(clip.id)})`, true);
    await sleep(900);
    const play = await evaluate(`(() => {
      const st = window.__cosy.getState();
      return { id: st.histId, err: st.histError, playing: st.histPlaying, dur: st.histDuration, pos: st.histElapsed };
    })()`);
    if (play.err) problems.push('replay reported an error: ' + play.err);
    if (!(play.dur > 0)) problems.push('replay did not report a duration: ' + JSON.stringify(play));
    if (!play.playing) problems.push('replay did not start: ' + JSON.stringify(play));

    fs.mkdirSync(OUT_DIR, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT_DIR, '50-audio-history.png'), Buffer.from(data, 'base64'));
  }
}

console.log(JSON.stringify({ problems, shots: fs.existsSync(OUT_DIR) ? ['ui-shots/50-audio-history.png'] : [] }, null, 2));
ws.close();
process.exit(problems.length ? 1 : 0);
