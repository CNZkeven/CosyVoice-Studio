// Copy a CPU-only OpenVINO runtime into the packaged backend stage.
//
// Why this exists: backend-stage-cpu/ is gitignored (2 GB of wheels), so the
// OpenVINO runtime the installer ships cannot live in the repo. Without this
// step a clean `npm run dist` produces an installer whose ov-cpu engine is a
// dead option — the same class of bug as the 0.3.8 stale app.py.
//
// The full wheel is 246 MB and mostly other people's plugins: the NPU compiler
// alone is 96 MB, the GPU plugin 34 MB, plus five frontends we never load. The
// CPU build needs openvino.dll + the CPU plugin + the IR/ONNX frontends + TBB,
// which is 77 MB on disk and ~12 MB compressed.
//
// The GPU plugin is kept on purpose: `ov-igpu` is the whole point of the 0.3.38
// engine work — run the TTS on the iGPU so the discrete card stays free for a
// game. Without this DLL the settings page greys the option out with "未检测到
// Intel 核显" even on machines that do have one. It is 34 MB on disk, ~12 MB
// compressed, and self-contained (OpenVINO bundles its OpenCL runtime).
// The NPU plugin stays dropped: 96 MB of compiler is not worth it for a beta
// fallback, and `ov-npu` remains unavailable in the bundled env.
//
//   node scripts/stage-openvino.cjs          # stage into backend-stage-cpu
//   node scripts/stage-openvino.cjs --force  # restage even if it looks done
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const src = path.resolve(root, '..', 'CosyVoice', '.venv', 'Lib', 'site-packages', 'openvino');
const dest = path.join(root, 'backend-stage-cpu', 'site-packages', 'openvino');
const force = process.argv.includes('--force');

const KEEP_LIBS = new Set([
  'openvino.dll',
  'openvino_c.dll',
  'openvino_intel_cpu_plugin.dll',
  'openvino_intel_gpu_plugin.dll',
  'openvino_ir_frontend.dll',
  'openvino_onnx_frontend.dll',
  'openvino_auto_plugin.dll',
  'openvino_auto_batch_plugin.dll',
  'openvino_hetero_plugin.dll',
  'tbb12.dll',
  'tbbbind_2_5.dll',
  'tbbmalloc.dll',
]);
const DROP_DIRS = ['include', 'cmake'];

function looksStaged() {
  return fs.existsSync(path.join(dest, 'libs', 'openvino_intel_cpu_plugin.dll'))
    && fs.existsSync(path.join(dest, 'libs', 'openvino_intel_gpu_plugin.dll'))
    && fs.existsSync(path.join(dest, 'libs', 'openvino_onnx_frontend.dll'))
    && fs.existsSync(path.join(dest, 'frontend'));
}

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

if (!fs.existsSync(src)) {
  console.warn('[ov] source wheel not found, skipped:', src);
  console.warn('[ov] the installer will ship without the OpenVINO engine');
  process.exit(0);
}

if (looksStaged() && !force) {
  console.log('[ov] already staged:', dest);
  process.exit(0);
}

console.log('[ov] staging', src, '->', dest);
rmrf(dest);
fs.cpSync(src, dest, { recursive: true });

for (const d of DROP_DIRS) rmrf(path.join(dest, d));

const libsDir = path.join(dest, 'libs');
let dropped = 0;
for (const name of fs.readdirSync(libsDir)) {
  if (!KEEP_LIBS.has(name)) {
    rmrf(path.join(libsDir, name));
    dropped += 1;
  }
}

let bytes = 0;
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else bytes += fs.statSync(full).size;
  }
};
walk(dest);
console.log(`[ov] staged ${(bytes / 1024 ** 2).toFixed(0)} MB, dropped ${dropped} unused libs`);

// A staged copy that cannot import is worse than no copy: the UI would offer an
// engine that crashes on switch. Fail loudly instead.
const { spawnSync } = require('node:child_process');
const py = path.join(root, 'backend-stage-cpu', 'python', 'python.exe');
if (fs.existsSync(py)) {
  const r = spawnSync(py, ['-c', 'import openvino as ov; print(ov.__version__, ov.Core().available_devices)'], {
    env: { ...process.env, PYTHONPATH: path.join(root, 'backend-stage-cpu', 'site-packages'), PYTHONNOUSERSITE: '1' },
    encoding: 'utf8',
  });
  if (r.status !== 0) {
    console.error('[ov] staged copy failed to import:\n' + (r.stderr || ''));
    process.exit(1);
  }
  console.log('[ov] import check:', (r.stdout || '').trim());
}
