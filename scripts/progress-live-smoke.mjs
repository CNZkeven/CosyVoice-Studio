// Live protocol check for the progress contract: a real backend, a real
// WebSocket, no renderer in the way.
//
// The composer used to draw a decorative 0% because the server never said how
// much work a job was. `start` now carries the sentence count and every
// finished sentence but the last emits `progress {done,total}`; this script
// proves that on the wire, so a regression in app.py fails loudly instead of
// quietly turning the bar back into decoration.
//
//   COSYVOICE_PORT=51702 ... python server/app.py &   (model loaded)
//   node scripts/progress-live-smoke.mjs 51702
//   node scripts/progress-live-smoke.mjs 51702 "长文本…"
const PORT = process.argv[2] || '51701';
const TEXT = process.argv[3]
  || '今天的天气非常不错，适合去公园里散步和拍照，顺便买些水果回家。第二段需要写得足够长，这样它才不会被并到上一段里面去。最后一段同样要足够长，收尾的时候才能看到第三句的进度变化。';

const voices = await (await fetch(`http://127.0.0.1:${PORT}/api/voices`)).json();
const vid = voices[0]?.id;
if (!vid) {
  console.error(JSON.stringify({ problems: ['no voices on the backend'] }, null, 2));
  process.exit(1);
}

const events = [];
let frames = 0;
let bytes = 0;
const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/ws`);
ws.binaryType = 'arraybuffer';
const finished = new Promise((resolve) => {
  ws.onopen = () => ws.send(JSON.stringify({ type: 'tts', voice_id: vid, text: TEXT }));
  ws.onmessage = (ev) => {
    if (typeof ev.data === 'string') {
      const m = JSON.parse(ev.data);
      events.push(m);
      if (m.type === 'done' || m.type === 'error') { try { ws.close(); } catch { /* noop */ } resolve(); }
    } else {
      frames += 1;
      bytes += ev.data.byteLength ?? 0;
    }
  };
  ws.onerror = (e) => { events.push({ type: 'socket-error', message: String(e?.message || e) }); resolve(); };
  ws.onclose = () => resolve();
});
await Promise.race([finished, new Promise((r) => setTimeout(r, 240000))]);

const start = events.find((e) => e.type === 'start');
const progress = events.filter((e) => e.type === 'progress').map((e) => `${e.done}/${e.total}`);
const doneEv = events.find((e) => e.type === 'done');
const problems = [];

if (events.some((e) => e.type === 'socket-error')) problems.push('socket failed: ' + JSON.stringify(events.find((e) => e.type === 'socket-error')));
if (!start) problems.push('no start message');
else if (!(start.sentences >= 1)) problems.push('start did not announce the sentence count: ' + JSON.stringify(start));
else if (start.sentences === 1) problems.push('text was not split into several sentences, rerun with a longer text');
else {
  if (progress[0] !== `1/${start.sentences}`) problems.push('first progress is not 1/n: ' + JSON.stringify(progress));
  const last = progress[progress.length - 1] || '';
  if (last !== `${start.sentences - 1}/${start.sentences}`) {
    problems.push('progress does not stop one short of the total (the last sentence is done): ' + JSON.stringify(progress));
  }
  const nums = progress.map((p) => Number(p.split('/')[0]));
  if (nums.some((n, i) => i && n <= nums[i - 1])) problems.push('progress went backwards or repeated: ' + JSON.stringify(progress));
}
if (!doneEv) problems.push('no done message');
if (frames === 0) problems.push('no pcm frames arrived');
if (bytes < 10000) problems.push('pcm payload is suspiciously small: ' + bytes + ' B');

console.log(JSON.stringify({ problems, voice: vid, start, progress, frames, bytes, done: doneEv }, null, 2));
process.exit(problems.length ? 1 : 0);
