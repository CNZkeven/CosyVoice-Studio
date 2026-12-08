// Static audit: every ipcRenderer.invoke channel in the preload must have a
// matching ipcMain.handle in the main process. We shipped 0.3.7 with
// `backend:pickArchive` exposed but never registered, which silently broke the
// env/model install buttons — this catches that class of bug before packaging.
//   node scripts/verify-ipc.cjs
const fs = require('node:fs');
const path = require('node:path');

const root = process.cwd();
const preload = fs.readFileSync(path.join(root, 'electron', 'preload.ts'), 'utf8');
const main = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');

const channels = [...preload.matchAll(/ipcRenderer\.invoke\(\s*'([^']+)'/g)].map((m) => m[1]);
const handleChannels = [...main.matchAll(/ipcMain\.handle\(\s*'([^']+)'/g)].map((m) => m[1]);
const handlerSet = new Set(handleChannels);

const missing = [...new Set(channels)].filter((c) => !handlerSet.has(c));
const unused = [...new Set(handleChannels)].filter((c) => !channels.includes(c));

console.log('preload invoke channels:', [...new Set(channels)].length);
for (const c of [...new Set(channels)]) console.log('  ' + (handlerSet.has(c) ? 'ok ' : 'MISSING ') + c);
if (unused.length) console.log('main handlers with no caller:', unused.join(', '));

if (missing.length) {
  console.error('\nFAIL: no ipcMain.handle for ' + missing.join(', '));
  process.exit(1);
}
console.log('\nOK: every preload channel is handled');
