// Verify that the packaged app.asar actually contains what the source says it
// should (assets + the media IPC). Run after `npm run dist`:
//   node scripts/verify-asar.cjs
const asar = require('@electron/asar');
const path = require('node:path');

const asarPath = path.resolve('release/win-unpacked/resources/app.asar');
const raw = asar.listPackage(asarPath);
const norm = raw.map((f) => f.replace(/\\/g, '/'));

const picks = norm.filter((f) => /^\/dist\//.test(f) || /^\/dist-electron\//.test(f));
console.log(picks.join('\n'));

const toNative = (f) => f.replace(/^\//, '').replace(/\//g, '\\');
const main = asar.extractFile(asarPath, toNative('/dist-electron/main.js')).toString();
const pre = asar.extractFile(asarPath, toNative('/dist-electron/preload.js')).toString();
console.log('main has media IPC:', main.includes('media:saveAudio'),
  '| preload has media:', pre.includes('media:saveAudio'));

const jsFile = picks.find((f) => /^\/dist\/assets\/.*\.js$/.test(f));
const bundle = asar.extractFile(asarPath, toNative(jsFile)).toString();
console.log('bundle:', jsFile,
  '| history page marker:', bundle.includes('hist-group'),
  '| disk fallback marker:', bundle.includes('saveAudio'));

const html = asar.extractFile(asarPath, 'dist\\index.html').toString();
console.log('index.html asset refs:', html.match(/assets\/[^"]+/g));

const problems = [];
if (!main.includes('media:saveAudio')) problems.push('main.js missing media IPC');
if (!pre.includes('media:saveAudio')) problems.push('preload.js missing media bridge');
if (!bundle.includes('hist-group')) problems.push('renderer bundle missing history page');
if (!norm.includes('/dist/pcm-worklet.js')) problems.push('pcm-worklet.js missing');

if (problems.length) {
  console.error('FAIL: ' + problems.join('; '));
  process.exit(1);
}
console.log('OK: asar contains renderer, preload bridge and media IPC');
