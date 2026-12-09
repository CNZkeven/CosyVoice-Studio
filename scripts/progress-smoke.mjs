// Checks that the generation indicator tells the truth.
//
//   npx vite preview --port 4174 &
//   msedge --headless=new --remote-debugging-port=9226 about:blank &
//   node scripts/progress-smoke.mjs http://localhost:4174/ 9226
//
// The old badge showed `receivedSec / (receivedSec + 0.9)` - an invented curve
// that sat at 0% for the whole run and then vanished when `done` flipped the
// dock into playback. The backend now reports the only unit of work that
// really exists (one finished sentence at a time), so this script replays both
// shapes of a job through a fake socket and asserts that:
//
//   * a multi-sentence job shows a number that actually climbs (1/3, 2/3),
//   * a single-sentence job shows no percentage at all - just the clock,
//   * the dock/badge never claims 0% for a job it cannot measure.
//
// No backend needed: WebSocket is replaced before the store opens one, so the
// PCM frames, the 'progress' events and the ordering against 'done' are all
// deterministic.

const PAGE_URL = process.argv[2] || 'http://localhost:4174/';
const PORT = process.argv[3] || '9226';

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
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
  return r.result.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: PAGE_URL });
await sleep(2600);

const problems = [];

// offline-friendly store: one fake voice, the backend marked online
await evaluate(`(() => {
  const v = { id: 'v-test', name: '测试音色', tags: ['中文'], cat: 'user', hue: 20, art: 'bars', duration: 0, favorite: false, source: 'user' };
  window.__cosy.setState({ voices: [v], currentVoiceId: 'v-test', serverOnline: true, status: 'idle' });
  window.__cosy.getState().setView('synth');
  return null;
})()`, true);
await sleep(500);

// Fake socket: plays a scripted job. `sentences` drives how many progress
// events exist, `gap` how long each sentence takes (ms).
const installFakeSocket = (sentences, gap) => `
(() => {
  window.__wsSent = [];
  class FakeSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.onopen = this.onmessage = this.onerror = this.onclose = null;
      setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 10);
    }
    send() {
      const emit = (o) => this.onmessage && this.onmessage({ data: JSON.stringify(o) });
      const N = ${sentences};
      const GAP = ${gap};
      setTimeout(() => emit({ type: 'start', sample_rate: 24000, sentences: N }), 40);
      let t = 40 + GAP; // the first sentence takes as long as the rest
      for (let s = 1; s <= N; s++) {
        setTimeout(() => {
          // two PCM frames per sentence, long enough to be a real WAV payload
          for (let f = 0; f < 2; f++) {
            const pcm = new Int16Array(6000);
            for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(2600 * Math.sin(i / 5));
            this.onmessage({ data: pcm.buffer });
          }
          if (s < N) emit({ type: 'progress', done: s, total: N });
          else emit({ type: 'done', duration: (N * 2 * 6000) / 24000, first_ms: 200, total_ms: 700, rtf: 0.3 });
        }, t);
        t += GAP;
      }
    }
    close() { this.readyState = 3; this.onclose && this.onclose({}); }
  }
  window.WebSocket = FakeSocket;
  return true;
})()`;

async function runJob(sentences, gap, ms) {
  await evaluate(installFakeSocket(sentences, gap), true);
  const before = await evaluate('window.__cosy.getState().history.length');
  await evaluate(`(() => { window.__cosy.getState().setText('这是一段用来检查进度的短文本。'); return null; })()`, true);
  void evaluate('window.__cosy.getState().generate(); null', true);
  // generate() awaits the audio worklet before it flips the status, so wait for
  // the run to actually start instead of sampling a still-idle store
  const waitStart = Date.now() + 4000;
  while (Date.now() < waitStart) {
    if (await evaluate('window.__cosy.getState().status') === 'generating') break;
    await sleep(60);
  }
  const series = [];
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    series.push(await evaluate(`(() => {
      const st = window.__cosy.getState();
      const badge = document.querySelector('.cs-gen-badge');
      const bar = document.querySelector('.synth-prog-bar');
      return {
        status: st.status, total: st.genTotal, done: st.genDone,
        pct: Math.round(st.genProgress * 100),
        time: st.timeLabel,
        badge: badge ? badge.textContent.trim() : null,
        barIndet: bar ? bar.classList.contains('indet') : null,
        barWidth: (() => { const i = bar && bar.querySelector('i'); return i ? getComputedStyle(i).width : ''; })(),
      };
    })()`));
    if (series[series.length - 1].status !== 'generating') break;
    await sleep(120);
  }
  await sleep(400);
  const after = await evaluate('window.__cosy.getState().history.length');
  const end = await evaluate(`(() => {
    const st = window.__cosy.getState();
    const h = st.history[0];
    return { status: st.status, blob: h ? h.audio.size : 0, duration: h ? h.duration : 0 };
  })()`);
  return { before, after, series, end };
}

// ---- 3 sentences: the number must climb, never sit at 0 ----
const multi = await runJob(3, 700, 4000);
const multiGen = multi.series.filter((s) => s.status === 'generating');
const multiTotals = [...new Set(multi.series.map((s) => s.total))];
if (!multiTotals.includes(3)) problems.push('server plan (3 sentences) never reached the store: ' + JSON.stringify(multiTotals));
const seen = [...new Set(multiGen.map((s) => s.pct))].sort((a, b) => a - b);
if (!seen.some((p) => p >= 30 && p <= 40)) problems.push('1/3 of the job never showed as ~33%: ' + JSON.stringify(seen));
if (!seen.some((p) => p >= 60 && p <= 70)) problems.push('2/3 of the job never showed as ~67%: ' + JSON.stringify(seen));
if (seen.filter((p) => p === 0).length === seen.length) problems.push('percentage stayed at 0 for the whole multi-sentence run: ' + JSON.stringify(seen));
const badges = multiGen.map((s) => s.badge).filter((b) => b !== null);
if (!badges.some((b) => /^(33|34|66|67)%$/.test(b))) problems.push('dock badge never showed a sentence percentage: ' + JSON.stringify(badges));
if (multiGen.some((s) => s.barIndet)) problems.push('multi-sentence job drew an indeterminate bar although it has a real fraction');
const widths = multiGen.map((s) => parseFloat(s.barWidth)).filter((n) => !Number.isNaN(n));
if (!(Math.max(...widths) > Math.min(...widths))) problems.push('progress bar width never grew: ' + JSON.stringify(widths));
const clocks = [...new Set(multiGen.map((s) => s.time))];
if (clocks.length < 2) problems.push('elapsed clock never ticked during generation: ' + JSON.stringify(clocks));
if (!/生成中 \d+\.\d 秒/.test(clocks[0] || '')) problems.push('time label is not an elapsed clock: ' + JSON.stringify(clocks[0]));
if (multi.after !== multi.before + 1) problems.push('multi-sentence job did not land in history: ' + multi.before + ' -> ' + multi.after);
if (multi.end.blob <= 44) problems.push('multi-sentence job produced an empty wav: ' + JSON.stringify(multi.end));

// ---- 1 sentence: no percentage may be invented ----
const single = await runJob(1, 900, 4000);
const singleGen = single.series.filter((s) => s.status === 'generating');
if (!single.series.some((s) => s.total === 1)) problems.push('single-sentence plan never reached the store: ' + JSON.stringify(single.series.map((s) => s.total)));
if (single.series.some((s) => s.badge !== null)) problems.push('single-sentence job still shows a percentage badge: ' + JSON.stringify([...new Set(single.series.map((s) => s.badge))]));
if (singleGen.length < 2) problems.push('single-sentence job ended before it could be observed: ' + JSON.stringify(single.series.map((x) => x.status)));
if (singleGen.some((s) => !s.barIndet)) problems.push('single-sentence job is not drawn as indeterminate: ' + JSON.stringify(singleGen.map((s) => s.barIndet)));
const singleClock = singleGen.length ? singleGen[singleGen.length - 1].time : '';
if (!/生成中 \d+\.\d 秒/.test(singleClock)) problems.push('single-sentence job shows no clock: ' + JSON.stringify(singleClock));
if (single.after !== single.before + 1) problems.push('single-sentence job did not land in history: ' + single.before + ' -> ' + single.after);

console.log(JSON.stringify({
  problems,
  multi: { pcts: seen, badges: [...new Set(badges)], clocks: clocks.slice(0, 4) },
  single: { badges: [...new Set(single.series.map((s) => s.badge))], clock: singleClock, indet: singleGen.map((s) => s.barIndet) },
}, null, 2));

ws.close();
process.exit(problems.length ? 1 : 0);
