// Packaged-mode smoke test: loads the built `dist/index.html` over the real
// `file://` origin inside Electron and checks the things that only break after
// packaging — IndexedDB availability, the preload bridge, and the media IPC
// (disk audio cache). Prints one `SMOKE {...}` line, then quits.
//
// Usage:  node_modules\electron\dist\electron.exe scripts\smoke-packaged.cjs
// (On some shells ELECTRON_RUN_AS_NODE is set globally; unset it first.)

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow } = require('electron');

// electron.exe is a GUI binary: stdout is not attached when spawned from a
// shell, so results also go to a file.
const REPORT = process.env.COSY_SMOKE_OUT
  || path.join(os.tmpdir(), 'cosy-studio-smoke.json');

function report(payload) {
  const line = JSON.stringify(payload, null, 2);
  try { fs.writeFileSync(REPORT, line); } catch { /* noop */ }
  try { console.log(line); } catch { /* noop */ }
}

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: {
      preload: path.join(__dirname, '..', 'dist-electron', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const pageErrors = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) pageErrors.push(message);
  });

  try {
    await win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
    const result = await win.webContents.executeJavaScript(`(async () => {
      const out = {
        protocol: location.protocol,
        hasBridge: !!window.studio,
        hasMedia: !!(window.studio && window.studio.media),
        nav: Array.from(document.querySelectorAll('.cs-nav-item')).map((b) => b.textContent),
      };
      try {
        await new Promise((resolve, reject) => {
          const req = indexedDB.open('smoke-idb', 1);
          req.onupgradeneeded = () => req.result.createObjectStore('t');
          req.onsuccess = () => { req.result.close(); resolve(); };
          req.onerror = () => reject(req.error);
        });
        out.indexedDB = 'ok';
      } catch (e) {
        out.indexedDB = 'FAIL: ' + (e && e.message ? e.message : String(e));
      }
      if (out.hasMedia) {
        try {
          const bytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);
          out.save = await window.studio.media.saveAudio('h_smoke', bytes);
          const back = await window.studio.media.readAudio('h_smoke');
          out.read = back ? Array.from(back).slice(0, 8) : null;
          await window.studio.media.deleteAudio('h_smoke');
          const gone = await window.studio.media.readAudio('h_smoke');
          out.afterDelete = gone === null ? 'null' : 'still-there';
        } catch (e) {
          out.mediaError = String(e && e.message ? e.message : e);
        }
      }
      return out;
    })()`);
    result.pageErrors = pageErrors;
    report({ ok: true, result, reportPath: REPORT });
  } catch (e) {
    report({ ok: false, error: String(e && e.stack ? e.stack : e) });
  } finally {
    win.destroy();
    app.quit();
  }
});
