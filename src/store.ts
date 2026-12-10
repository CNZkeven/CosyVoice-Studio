import { create } from 'zustand';
import type { Voice, HistoryItem, GenStatus, ModelEntry, InstallKind, InstallProgress, ServerPhase, ServerState, SynthParams, TonePreset } from './types';
import type { KeepMode, DevicePref, DeviceEntry, SystemInfo, GenParams, GenMetrics, ServiceConfig, HealthPayload, EngineId, EngineEntry } from './api';
import { INSTRUCT_CHIPS, SYNTH_DEFAULTS } from './types';
import * as api from './api';
import { StreamPlayer } from './audio';
import { idbPut, idbGet, idbDel, idbClear } from './idb';

type View = 'square' | 'synth' | 'stream' | 'clone' | 'history' | 'downloads' | 'settings' | 'about' | 'personalize';

const SAMPLE_RATE = 24000;
const WAVE_BARS = 48;

// ---- wallpaper (个性化页) ----
export type WallEffect = 'none' | 'gauss' | 'corrugate' | 'lens' | 'ripple';
export type WallState = {
  /** show the wallpaper at all (the image file may exist while switched off) */
  enabled: boolean;
  /** wallpaper opacity 0.2..1 */
  opacity: number;
  effect: WallEffect;
  /** displacement / blur strength 0..100 */
  strength: number;
  /** pane backdrop blur px 0..24, keeps text readable over the image */
  cardBlur: number;
  /** pane background opacity % 30..100 */
  cardAlpha: number;
};

const WALL_KEY = 'cosy-wall';

function loadWallPrefs(): WallState {
  const base: WallState = { enabled: false, opacity: 1, effect: 'gauss', strength: 35, cardBlur: 10, cardAlpha: 82 };
  try {
    const raw = JSON.parse(localStorage.getItem(WALL_KEY) || '{}');
    return { ...base, ...(raw && typeof raw === 'object' ? raw : {}) } as WallState;
  } catch { return base; }
}

function wallMime(ext: string): string {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'bmp') return 'image/bmp';
  return 'image/jpeg';
}

function buildWaveBars(rms: number[]): number[] {
  // Fractional windows: with 48 fixed buckets the sample count is rarely 48 —
  // long audio arrives in few big WS frames (one per sentence), so a naive
  // `slice(i*per, (i+1)*per)` left buckets beyond the sample count empty and
  // the ripple died mid-track. Mapping each bucket to a fractional slice of
  // the samples covers both directions: samples > buckets (average) and
  // samples < buckets (neighbours repeat), so the bars always span the track.
  const bars: number[] = [];
  if (rms.length === 0) return Array.from({ length: WAVE_BARS }, () => 0.08);
  const per = rms.length / WAVE_BARS;
  for (let i = 0; i < WAVE_BARS; i++) {
    const a = Math.floor(i * per);
    const b = Math.max(a + 1, Math.ceil((i + 1) * per));
    const slice = rms.slice(a, b);
    const v = slice.reduce((acc, c) => acc + c, 0) / slice.length;
    bars.push(Math.max(0.08, Math.min(1, v * 3.4)));
  }
  return bars;
}

function buildWavBlob(pcm: Int16Array[]): Blob {
  const total = pcm.reduce((a, c) => a + c.length, 0);
  const buf = new ArrayBuffer(44 + total * 2);
  const view = new DataView(buf);
  const w = (off: number, str: string) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
  w(0, 'RIFF'); view.setUint32(4, 36 + total * 2, true); w(8, 'WAVE');
  w(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true); view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  w(36, 'data'); view.setUint32(40, total * 2, true);
  let off = 44;
  pcm.forEach((c) => { for (let i = 0; i < c.length; i++) view.setInt16(off + i * 2, c[i], true); off += c.length * 2; });
  return new Blob([buf], { type: 'audio/wav' });
}

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `0${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function loadLocalApiKey(): string {
  return localStorage.getItem('cosy-api-key') || '';
}

// module-scoped audio session (not part of reactive state)
const player = new StreamPlayer();
let pcmChunks: Int16Array[] = [];
let rmsHist: number[] = [];
let lastBlob: Blob | null = null;
let cancelHandle: { cancel(): void } | null = null;
let genTick: ReturnType<typeof setInterval> | null = null;
let rafId = 0;

export type InstallPhase = 'extract' | 'finalize' | 'starting' | 'done' | 'error';

export interface InstallJob {
  kind: InstallKind;
  title: string;
  subtitle?: string;
  percent: number;
  phase: InstallPhase;
  stage: string;
  error?: string;
}

export interface AppDialog {
  tone: 'ok' | 'warn' | 'error';
  title: string;
  message: string;
  /** primary action label; omit for a plain notice */
  confirmLabel?: string;
  cancelLabel?: string;
  /** offer the one-click restart button */
  restart?: boolean;
  onConfirm?: () => void;
  onCancel?: () => void;
}

interface StudioState {
  view: View;
  theme: 'light' | 'dark';
  // ---- wallpaper (个性化页) ----
  wall: WallState;
  /** object URL of the stored wallpaper; null when none */
  wallImg: string | null;
  setWall(p: Partial<WallState>): void;
  /** store the picked image via main and refresh the preview */
  attachWall(file: File): Promise<boolean>;
  clearWall(): Promise<void>;
  /** read the stored wallpaper from main (called on bootstrap) */
  refreshWall(): Promise<void>;
  serverOnline: boolean;
  // ---- backend boot telemetry (driven by main via server:state) ----
  serverPhase: ServerPhase;
  serverSince: number | null;
  serverHint: string;
  serverAttempt: number;
  serverElapsedMs: number;
  /** Mirror a `server:state` payload into the store (phase + online flag). */
  applyServerState(s: ServerState): void;
  /** Ask main to bring the backend up; joins an in-flight boot instead of racing it. */
  ensureBackend(): Promise<boolean>;
  health: HealthPayload | null;
  models: ModelEntry[];
  modelSwitching: boolean;
  modelError: string | null;
  keepMode: KeepMode;
  resident: string;
  keepSaving: boolean;
  devicePref: DevicePref;
  activeDevice: string;
  devices: DeviceEntry[];
  deviceSaving: boolean;
  /** active inference engine; `ov-*` runs on the Intel iGPU / NPU instead of CUDA */
  engine: EngineId;
  engines: EngineEntry[];
  engineSaving: boolean;
  /** where the OpenVINO IR drop lives on disk ('' = not downloaded) */
  ovModelDir: string;
  torchFp16: boolean;
  sysInfo: SystemInfo | null;
  voices: Voice[];
  /** preset ids removed from the library — restorable, the files stay on disk */
  hiddenVoices: string[];
  currentVoiceId: string;
  search: string;

  text: string;
  chips: string[]; // selected chip labels
  /** free-form instruct line, appended after the chips */
  customInstruct: string;
  synthParams: SynthParams;
  /** true once the user touched a knob: the panel then stops mirroring the server defaults */
  synthDirty: boolean;
  /** seed actually used by the last run (kept for "reproduce this clip") */
  lastRunSeed: number | null;
  status: GenStatus;
  genProgress: number; // 0..1 finished sentences
  genTotal: number; // sentences the server plans to synthesize (0 = unknown)
  genDone: number; // sentences already out
  playProgress: number; // 0..1 played
  pcmError: string | null;
  waveBars: number[];
  liveBars: number;
  playedRatio: number;
  timeLabel: string;
  paused: boolean;
  hasAudio: boolean;
  lastMetrics: GenMetrics | null;
  serviceConfig: ServiceConfig | null;
  localApiKey: string;

  history: HistoryItem[];
  historyOpen: boolean;
  modalVoice: Voice | null;

  // ---- package install overlay / blocking dialogs (blurred backdrop) ----
  installJob: InstallJob | null;
  dialog: AppDialog | null;
  beginInstall(job: { kind: InstallKind; title: string; subtitle?: string }): void;
  patchInstall(patch: Partial<InstallJob>): void;
  finishInstall(patch?: Partial<InstallJob>): void;
  clearInstall(): void;
  showDialog(d: AppDialog): void;
  closeDialog(): void;
  /** Reconnect after an install: start/restart the backend, then re-bootstrap. */
  reconnectBackend(): Promise<boolean>;

  // ---- pending-restart banner --------------------------------------------
  // Big installs (env archives, model packages) only take effect after the
  // app restarts. Instead of restarting the backend right away and then
  // asking the user to restart the app anyway (a wasted boot), installs set
  // this hint; a banner above every page offers a one-click relaunch and the
  // user is free to keep downloading other things first.
  restartHint: string | null;
  setRestartHint(reason: string): void;
  clearRestartHint(): void;

  // history playback (single global <audio>, so only one clip plays at a time)
  histId: string | null;
  histPlaying: boolean;
  histProgress: number; // 0..1
  histElapsed: number;
  histDuration: number;
  histError: string | null;
  playHistory(id: string): Promise<void>;
  toggleHistoryPlay(id: string): Promise<void>;
  stopHistory(): void;
  downloadHistory(id: string): Promise<void>;
  exportHistory(ids: string[]): Promise<{ ok: number; failed: number; canceled: boolean }>;
  /** Save a text file (CSV/JSON) through the same one-folder bridge used for WAV batches. */
  exportFile(name: string, text: string, mime?: string): Promise<boolean>;

  setView(v: View): void;
  setServiceConfig(patch: Parameters<typeof api.postService>[0]): Promise<void>;
  setLocalApiKey(key: string): void;
  generate(): Promise<void>;
  cancelGenerate(): void;
  togglePlay(): Promise<void>;
  replay(): void;
  downloadWav(): void;
  toggleTheme(): void;
  bootstrap(): Promise<void>;
  /** Cheap health-only poll (used while the model warms up). */
  refreshHealth(): Promise<void>;
  refreshVoices(): Promise<void>;
  /** Remove a voice (clones are deleted, presets are hidden). */
  deleteVoice(id: string): Promise<boolean>;
  /** Bring removed presets back; no ids restores all of them. */
  restorePresets(ids?: string[]): Promise<number>;
  switchModel(id: string): Promise<void>;
  setKeepMode(mode: KeepMode): Promise<void>;
  setDevicePref(pref: DevicePref): Promise<void>;
  /** Switch inference engine; rebuilds the model, so it can take ~20 s. */
  setEngine(id: EngineId): Promise<void>;
  setTorchFp16(on: boolean): Promise<void>;
  loadSystemInfo(): Promise<void>;
  refreshResidency(): Promise<void>;
  selectVoice(id: string): void;
  setSearch(s: string): void;
  setText(t: string): void;
  toggleChip(label: string, group: string): void;
  /** radio-style select for a whole group (used by the dialect dropdown); '' clears it */
  setGroupChip(group: string, label: string): void;
  setCustomInstruct(v: string): void;
  setSynthParams(patch: Partial<SynthParams>): void;
  /** fall back to the server's own defaults */
  resetSynthParams(): void;
  /** named 语气 bundles (chips + free-form line + delivery knobs) */
  tonePresets: TonePreset[];
  /** Save the current tone under `name`; an existing name is overwritten in place. */
  saveTonePreset(name: string): TonePreset | null;
  applyTonePreset(id: string): void;
  deleteTonePreset(id: string): void;
  setHistoryOpen(open: boolean): void;
  setModalVoice(v: Voice | null): void;
  addHistory(item: HistoryItem): void;
  removeHistory(id: string): void;
  clearHistory(): void;
  /** Flag clips as written out (shows the "已导出" badge, drives the unexported filter). */
  markExported(ids: string[]): void;
  setStatus(s: GenStatus, patch?: Partial<StudioState>): void;
}

const HISTORY_KEY = 'cosy-studio-history';
const HISTORY_CAP = 200;
const ART_KINDS = ['bars', 'rings', 'petals', 'dots', 'sunburst', 'zigzag'];

// ---- history playback: one shared <audio> element, one clip at a time ----
const histAudio = new Audio();
histAudio.preload = 'metadata';
let histUrl: string | null = null;

function releaseHistUrl(): void {
  if (histUrl) {
    URL.revokeObjectURL(histUrl);
    histUrl = null;
  }
}

async function loadHistoryBlob(id: string): Promise<Blob | undefined> {
  const hit = useStudio.getState().history.find((h) => h.id === id);
  if (hit?.audio) return hit.audio;
  return idbGet(id);
}

// A WAV that is only its 44-byte RIFF header carries no samples, so the audio
// element will refuse it. 0.3.x wrote such clips when the PCM frames were still
// in flight at 'done' time; nothing can be recovered, so say what happened
// instead of blaming the sound card.
const HEADER_ONLY = 44;
const EMPTY_CLIP_HINT = '这段音频是空文件（旧版本写入缺陷），请用同样的内容重新合成一次';

function isHeaderOnly(blob: Blob | undefined): boolean {
  return !!blob && blob.size <= HEADER_ONLY;
}

async function playHistoryTrack(id: string): Promise<void> {
  const blob = await loadHistoryBlob(id);
  if (!blob) {
    useStudio.setState({ histId: id, histPlaying: false, histError: '音频文件已丢失（可能已被清理）' });
    return;
  }
  if (isHeaderOnly(blob)) {
    useStudio.setState({ histId: id, histPlaying: false, histProgress: 0, histError: EMPTY_CLIP_HINT });
    return;
  }
  histAudio.pause();
  releaseHistUrl();
  histUrl = URL.createObjectURL(blob);
  histAudio.src = histUrl;
  useStudio.setState({
    histId: id, histPlaying: false, histProgress: 0, histElapsed: 0,
    histDuration: 0, histError: null,
  });
  try {
    await histAudio.play();
    useStudio.setState({ histPlaying: true });
  } catch {
    useStudio.setState({ histPlaying: false, histError: '播放失败，请检查系统音频输出' });
  }
}

function triggerDownload(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// localStorage can be hand-edited and survives upgrades, so treat what comes
// back as untrusted: coerce every field the UI renders and drop rows that
// cannot be repaired. (A record without `chips` used to blank the whole page.)
function loadHistory(): HistoryItem[] {
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];

  const out: HistoryItem[] = [];
  for (const row of raw as Array<Record<string, unknown>>) {
    if (!row || typeof row !== 'object') continue;
    const id = typeof row.id === 'string' ? row.id : '';
    const text = typeof row.text === 'string' ? row.text : '';
    if (!id || !text) continue;
    const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const createdAt = num(row.createdAt);
    const duration = num(row.duration);
    const hue = num(row.hue);
    const exportedAt = num(row.exportedAt);
    out.push({
      id,
      text,
      voiceId: typeof row.voiceId === 'string' ? row.voiceId : '',
      voiceName: typeof row.voiceName === 'string' ? row.voiceName : '未知音色',
      hue: typeof hue === 'number' ? ((hue % 360) + 360) % 360 : 18,
      art: typeof row.art === 'string' && ART_KINDS.includes(row.art) ? row.art : 'bars',
      chips: Array.isArray(row.chips) ? row.chips.filter((c): c is string => typeof c === 'string') : [],
      duration: typeof duration === 'number' ? Math.max(0, duration) : 0,
      createdAt: typeof createdAt === 'number' ? createdAt : Date.now(),
      ...(typeof exportedAt === 'number' ? { exportedAt } : {}),
    });
    if (out.length >= HISTORY_CAP) break;
  }

  // Self-heal: rows that had to be dropped (junk, missing id/text, overflow)
  // should not survive into the next launch.
  if (raw.length !== out.length) {
    try {
      saveHistory(out);
    } catch {
      /* storage full / blocked — the in-memory list is still correct */
    }
  }
  return out;
}

function saveHistory(items: HistoryItem[]): void {
  // blobs are not JSON-serializable; persist metadata only
  localStorage.setItem(HISTORY_KEY, JSON.stringify(items.map(({ audio, ...rest }) => rest)));
}

const SYNTH_KEY = 'cosy-synth-params';

// Settings are typed by hand into localStorage too, so clamp everything back
// into the range the backend accepts before it reaches a request.
function loadSynthParams(): { params: SynthParams; dirty: boolean } {
  const p: SynthParams = { ...SYNTH_DEFAULTS };
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(SYNTH_KEY) || 'null');
  } catch {
    return { params: p, dirty: false };
  }
  if (!raw || typeof raw !== 'object') return { params: p, dirty: false };
  const row = raw as Record<string, unknown>;
  const num = (v: unknown, lo: number, hi: number, fb: number) =>
    (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
  const seed = row.seed;
  return {
    params: {
      speed: Math.round(num(row.speed, 0.5, 2, p.speed) * 100) / 100,
      seed: typeof seed === 'number' && Number.isFinite(seed) ? Math.max(0, Math.floor(seed)) : null,
      topK: Math.round(num(row.topK, 1, 100, p.topK)),
      flowSteps: Math.round(num(row.flowSteps, 2, 40, p.flowSteps)),
      maxRatio: Math.round(num(row.maxRatio, 2, 60, p.maxRatio)),
      minRatio: Math.round(num(row.minRatio, 1, 20, p.minRatio)),
      sentMinLen: Math.round(num(row.sentMinLen, 4, 80, p.sentMinLen)),
      textFrontend: typeof row.textFrontend === 'boolean' ? row.textFrontend : p.textFrontend,
    },
    dirty: true,
  };
}

const initialSynth = loadSynthParams();

const TONE_KEY = 'cosy-tone-presets';
const TONE_CAP = 40;

// Same posture as history: the file is hand-editable, so repair instead of
// trusting it. A preset missing its params would crash the chip row on load.
function loadTonePresets(): TonePreset[] {
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(TONE_KEY) || '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const d = SYNTH_DEFAULTS;
  const num = (v: unknown, lo: number, hi: number, fb: number) =>
    (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
  const out: TonePreset[] = [];
  for (const row of raw as Array<Record<string, unknown>>) {
    if (!row || typeof row !== 'object') continue;
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!name) continue;
    const p = (row.params && typeof row.params === 'object' ? row.params : {}) as Record<string, unknown>;
    out.push({
      id: typeof row.id === 'string' && row.id ? row.id : `t_${out.length}_${Date.now()}`,
      name: name.slice(0, 40),
      chips: Array.isArray(row.chips) ? row.chips.filter((c): c is string => typeof c === 'string') : [],
      customInstruct: typeof row.customInstruct === 'string' ? row.customInstruct : '',
      params: {
        speed: Math.round(num(p.speed, 0.5, 2, d.speed) * 100) / 100,
        topK: Math.round(num(p.topK, 1, 100, d.topK)),
        flowSteps: Math.round(num(p.flowSteps, 2, 40, d.flowSteps)),
        maxRatio: Math.round(num(p.maxRatio, 2, 60, d.maxRatio)),
        minRatio: Math.round(num(p.minRatio, 1, 20, d.minRatio)),
        sentMinLen: Math.round(num(p.sentMinLen, 4, 80, d.sentMinLen)),
        textFrontend: typeof p.textFrontend === 'boolean' ? p.textFrontend : d.textFrontend,
      },
      createdAt: typeof row.createdAt === 'number' ? row.createdAt : Date.now(),
    });
    if (out.length >= TONE_CAP) break;
  }
  return out;
}

function saveTonePresets(items: TonePreset[]): void {
  try {
    localStorage.setItem(TONE_KEY, JSON.stringify(items));
  } catch {
    /* storage full — the in-memory list is still usable this session */
  }
}

export const useStudio = create<StudioState>((set, get) => ({
  view: 'square',
  theme: (localStorage.getItem('cosy-studio-theme') as 'light' | 'dark') || 'light',
  wall: loadWallPrefs(),
  wallImg: null,
  serverOnline: false,
  serverPhase: 'stopped',
  serverSince: null,
  serverHint: '',
  serverAttempt: 0,
  serverElapsedMs: 0,
  applyServerState: (s) => {
    const online = !!s.running;
    set({
      serverOnline: online,
      serverPhase: online ? 'ready' : s.phase,
      serverSince: s.startedAt,
      serverHint: s.hint || '',
      serverAttempt: s.attempt || 0,
      serverElapsedMs: s.elapsedMs || 0,
    });
  },
  ensureBackend: async () => {
    const bridge = typeof window !== 'undefined' ? window.studio?.server : undefined;
    if (!bridge) return false;
    // paint the ring immediately; main will broadcast the authoritative phase
    set((s) => (s.serverOnline ? {} : { serverPhase: 'starting', serverHint: s.serverHint || '正在启动推理服务…' }));
    try {
      const r = await bridge.start();
      get().applyServerState(r);
      if (!r.ok) return false;
      await get().bootstrap();
      return get().serverOnline;
    } catch {
      return false;
    }
  },
  health: null,
  models: [],
  modelSwitching: false,
  modelError: null,
  keepMode: 'always',
  resident: 'cuda',
  keepSaving: false,
  devicePref: 'auto' as DevicePref,
  activeDevice: 'cpu',
  devices: [],
  deviceSaving: false,
  engine: 'torch' as EngineId,
  engines: [],
  engineSaving: false,
  ovModelDir: '',
  torchFp16: false,
  sysInfo: null,
  voices: [],
  hiddenVoices: [],
  currentVoiceId: '',
  search: '',

  text: '',
  chips: [],
  customInstruct: '',
  synthParams: initialSynth.params,
  synthDirty: initialSynth.dirty,
  tonePresets: loadTonePresets(),
  lastRunSeed: null,
  status: 'idle',
  genProgress: 0,
  genTotal: 0,
  genDone: 0,
  playProgress: 0,
  pcmError: null,
  waveBars: Array.from({ length: WAVE_BARS }, () => 0.16),
  liveBars: 0,
  playedRatio: 0,
  timeLabel: '00:00 / 00:00',
  paused: false,
  hasAudio: false,
  lastMetrics: null,
  serviceConfig: null,
  localApiKey: loadLocalApiKey(),

  history: loadHistory(),
  historyOpen: false,
  modalVoice: null,

  installJob: null,
  dialog: null,
  beginInstall: (job) => set({
    installJob: {
      kind: job.kind,
      title: job.title,
      subtitle: job.subtitle,
      percent: 0,
      phase: 'extract',
      stage: '准备解压…',
    },
  }),
  patchInstall: (patch) => set((s) => (s.installJob ? { installJob: { ...s.installJob, ...patch } } : {})),
  finishInstall: (patch) => set((s) => (s.installJob ? { installJob: { ...s.installJob, ...patch, percent: 100 } } : {})),
  clearInstall: () => set({ installJob: null }),
  restartHint: null,
  setRestartHint: (reason) => set({ restartHint: reason }),
  clearRestartHint: () => set({ restartHint: null }),
  showDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),
  reconnectBackend: async () => {
    const bridge = typeof window !== 'undefined' ? window.studio?.server : undefined;
    try {
      if (bridge) {
        set({ serverPhase: 'starting', serverHint: '正在重启推理服务…' });
        const r = await bridge.restart();
        get().applyServerState(r);
        if (!r.ok) { set({ serverOnline: false }); return false; }
      }
      // give the server a beat, then run the normal bootstrap so voices/models refresh
      await new Promise((r) => setTimeout(r, 300));
      await get().bootstrap();
      return get().serverOnline;
    } catch {
      set({ serverOnline: false });
      return false;
    }
  },

  histId: null,
  histPlaying: false,
  histProgress: 0,
  histElapsed: 0,
  histDuration: 0,
  histError: null,

  playHistory: async (id) => {
    if (get().histId === id && histAudio.src) {
      try { await histAudio.play(); } catch { /* keep state */ }
      return;
    }
    await playHistoryTrack(id);
  },
  toggleHistoryPlay: async (id) => {
    if (get().histId === id && histAudio.src) {
      if (histAudio.paused) {
        try { await histAudio.play(); } catch { set({ histError: '播放失败' }); }
      } else {
        histAudio.pause();
      }
      return;
    }
    await playHistoryTrack(id);
  },
  stopHistory: () => {
    histAudio.pause();
    histAudio.currentTime = 0;
    set({ histPlaying: false, histProgress: 0, histElapsed: 0 });
  },
  downloadHistory: async (id) => {
    const h = get().history.find((x) => x.id === id);
    const blob = await loadHistoryBlob(id);
    if (!blob) { set({ histError: '音频文件已丢失（可能已被清理）' }); return; }
    if (isHeaderOnly(blob)) { set({ histError: EMPTY_CLIP_HINT }); return; }
    triggerDownload(blob, `cosyvoice_${h?.voiceId || 'voice'}_${id.replace(/^h_/, '')}.wav`);
  },
  exportHistory: async (ids) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    const nameOf = (id: string) => {
      const h = get().history.find((x) => x.id === id);
      const d = new Date(h?.createdAt || Date.now());
      const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
      return `cosyvoice_${h?.voiceId || 'voice'}_${stamp}.wav`;
    };

    const items: { id: string; name: string; data: Uint8Array<ArrayBuffer> }[] = [];
    let missing = 0;
    for (const id of ids) {
      const blob = await loadHistoryBlob(id);
      if (!blob || isHeaderOnly(blob)) { missing += 1; continue; }
      items.push({ id, name: nameOf(id), data: new Uint8Array(await blob.arrayBuffer()) });
    }
    if (items.length === 0) return { ok: 0, failed: missing, canceled: false };

    // Electron: one folder picker + one write pass. A plain <a download> per
    // clip would show a Save-As dialog for every single file.
    const bridge = typeof window !== 'undefined' ? window.studio?.media?.exportBatch : undefined;
    if (bridge) {
      try {
        const r = await bridge(items.map(({ name, data }) => ({ name, data })));
        if (r.ok > 0) get().markExported(items.slice(0, r.ok).map((it) => it.id));
        return { ok: r.ok, failed: r.failed + missing, canceled: !!r.canceled };
      } catch {
        /* fall through to the browser path */
      }
    }

    let ok = 0;
    let failed = missing;
    for (const it of items) {
      triggerDownload(new Blob([it.data], { type: 'audio/wav' }), it.name);
      ok += 1;
      get().markExported([it.id]);
      await new Promise((r) => setTimeout(r, 420));
    }
    return { ok, failed, canceled: false };
  },

  exportFile: async (name, text, mime = 'text/plain;charset=utf-8') => {
    const bytes = new TextEncoder().encode(text);
    const bridge = typeof window !== 'undefined' ? window.studio?.media?.exportBatch : undefined;
    if (bridge) {
      try {
        const r = await bridge([{ name, data: bytes }]);
        return !r.canceled && r.ok > 0;
      } catch {
        /* fall through to the browser path */
      }
    }
    triggerDownload(new Blob([bytes], { type: mime }), name);
    return true;
  },

  setView: (view) => set({ view }),
  setServiceConfig: async (patch) => {
    try {
      const cfg = await api.postService(patch);
      set({ serviceConfig: cfg });
    } catch { /* keep previous */ }
  },
  setLocalApiKey: (key) => {
    localStorage.setItem('cosy-api-key', key);
    api.setApiKey(key);
    set({ localApiKey: key });
  },
  cancelGenerate: () => {
    cancelHandle?.cancel();
    cancelHandle = null;
    if (genTick) { clearInterval(genTick); genTick = null; }
    cancelAnimationFrame(rafId);
    set({ status: 'idle', genProgress: 0, genTotal: 0, genDone: 0, timeLabel: '00:00 / 00:00' });
  },
  generate: async () => {
    const st = get();
    const voice = st.voices.find((v) => v.id === st.currentVoiceId) || st.voices[0];
    if (!voice || !st.text.trim()) return;
    if (st.status === 'generating') { get().cancelGenerate(); return; }

    await player.ensure(SAMPLE_RATE);
    histAudio.pause();
    player.clear();
    pcmChunks = [];
    rmsHist = [];
    lastBlob = null;
    set({
      status: 'generating', genProgress: 0, genTotal: 0, genDone: 0,
      liveBars: 0, playedRatio: 0, paused: false,
      hasAudio: false, lastMetrics: null,
      waveBars: Array.from({ length: WAVE_BARS }, () => 0.16),
      timeLabel: '生成中 0.0 秒',
    });

    // the clock is the only honest signal before a sentence lands: the model
    // finishes a sentence at a time, so a short text has no intermediate
    // percentage to show at all
    const t0 = Date.now();
    if (genTick) clearInterval(genTick);
    genTick = setInterval(() => {
      if (get().status !== 'generating') return;
      set({ timeLabel: `生成中 ${((Date.now() - t0) / 1000).toFixed(1)} 秒` });
    }, 200);

    const chipInstruct = INSTRUCT_CHIPS.filter((c) => st.chips.includes(c.label)).map((c) => c.instruct).join(' ');
    const custom = st.customInstruct.trim();
    const instruct = [chipInstruct, custom].filter(Boolean).join(' ');
    const p = st.synthParams;
    const seed = p.seed ?? Math.floor(Math.random() * 1e8);
    const req: GenParams = {
      voice_id: voice.id, text: st.text, instruct, seed,
      speed: p.speed, top_k: p.topK, flow_steps: p.flowSteps,
      max_ratio: p.maxRatio, min_ratio: p.minRatio,
      sent_min_len: p.sentMinLen, text_frontend: p.textFrontend,
    };
    set({ lastRunSeed: seed });

    const handle = api.streamTts(req, {
      onStart: (_sampleRate, sentences) => set({ genTotal: sentences }),
      onSentence: (done, total) => set({
        genDone: done, genTotal: total,
        genProgress: total > 0 ? Math.min(0.99, done / total) : 0,
      }),
      onChunk: (pcm) => {
        pcmChunks.push(pcm);
        player.push(pcm);
        let sum = 0;
        for (let i = 0; i < pcm.length; i++) sum += (pcm[i] / 32768) ** 2;
        rmsHist.push(Math.sqrt(sum / pcm.length));
        set({
          liveBars: get().liveBars + 1,
          hasAudio: true,
        });
      },
      onDone: (metrics) => {
        if (genTick) { clearInterval(genTick); genTick = null; }
        lastBlob = buildWavBlob(pcmChunks);
        // no samples means there is nothing to replay: do not leave a dead
        // entry in the history that can only fail later
        if (lastBlob.size <= HEADER_ONLY) {
          set({ status: 'idle', timeLabel: '后端没有返回音频数据，本次未记录' });
          return;
        }
        // one id for both IndexedDB key and history entry, otherwise the
        // two Date.now() calls can differ and replay after restart breaks
        const historyId = `h_${Date.now()}`;
        void idbPut(historyId, lastBlob);
        get().addHistory({
          id: historyId,
          voiceId: voice.id, voiceName: voice.name, hue: voice.hue, art: voice.art,
          text: st.text, chips: st.chips, duration: metrics.duration,
          createdAt: Date.now(), audio: lastBlob,
        });
        set({
          status: 'playing', lastMetrics: metrics,
          waveBars: buildWaveBars(rmsHist),
          timeLabel: `00:00 / ${fmt(metrics.duration)}`,
        });
        const paint = () => {
          const total = Math.max(0.1, player.receivedSec);
          set({ playedRatio: Math.min(1, player.playedSec / total), timeLabel: `${fmt(player.playedSec)} / ${fmt(total)}` });
          if (!player.paused && player.done) { set({ status: 'idle', paused: false }); return; }
          rafId = requestAnimationFrame(paint);
        };
        rafId = requestAnimationFrame(paint);
      },
      onError: (msg) => {
        if (genTick) { clearInterval(genTick); genTick = null; }
        set({ status: 'idle', timeLabel: msg });
      },
    });
    cancelHandle = handle;
    void handle.promise.then(() => {
      if (genTick) { clearInterval(genTick); genTick = null; }
      if (get().status === 'generating') set({ status: 'idle' });
    });
  },
  togglePlay: async () => {
    if (pcmChunks.length === 0) return;
    if (player.paused) {
      await player.resume();
      set({ paused: false, status: 'playing' });
      const paint = () => {
        const total = Math.max(0.1, player.receivedSec);
        set({ playedRatio: Math.min(1, player.playedSec / total), timeLabel: `${fmt(player.playedSec)} / ${fmt(total)}` });
        if (!player.paused && player.done) { set({ status: 'idle', paused: false }); return; }
        rafId = requestAnimationFrame(paint);
      };
      rafId = requestAnimationFrame(paint);
    } else if (get().status === 'playing') {
      player.pause();
      cancelAnimationFrame(rafId);
      set({ paused: true });
    }
  },
  replay: () => {
    if (pcmChunks.length === 0) return;
    void player.ensure(SAMPLE_RATE).then(() => {
      player.clear();
      pcmChunks.forEach((c) => player.push(c));
      set({ status: 'playing', paused: false });
      const paint = () => {
        const total = Math.max(0.1, player.receivedSec);
        set({ playedRatio: Math.min(1, player.playedSec / total), timeLabel: `${fmt(player.playedSec)} / ${fmt(total)}` });
        if (!player.paused && player.done) { set({ status: 'idle', paused: false }); return; }
        rafId = requestAnimationFrame(paint);
      };
      rafId = requestAnimationFrame(paint);
    });
  },
  downloadWav: () => {
    if (pcmChunks.length === 0) return;
    const total = pcmChunks.reduce((a, c) => a + c.length, 0);
    const buf = new ArrayBuffer(44 + total * 2);
    const view = new DataView(buf);
    const w = (off: number, str: string) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
    w(0, 'RIFF'); view.setUint32(4, 36 + total * 2, true); w(8, 'WAVE');
    w(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, SAMPLE_RATE, true); view.setUint32(28, SAMPLE_RATE * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    w(36, 'data'); view.setUint32(40, total * 2, true);
    let off = 44;
    pcmChunks.forEach((c) => { for (let i = 0; i < c.length; i++) view.setInt16(off + i * 2, c[i], true); off += c.length * 2; });
    const url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `cosyvoice_${Date.now()}.wav`;
    a.click();
    URL.revokeObjectURL(url);
  },
  toggleTheme: () => {
    const theme = get().theme === 'light' ? 'dark' : 'light';
    localStorage.setItem('cosy-studio-theme', theme);
    set({ theme });
  },
  // ---- wallpaper ----
  setWall: (p) => {
    const wall = { ...get().wall, ...p };
    localStorage.setItem(WALL_KEY, JSON.stringify(wall));
    set({ wall });
  },
  attachWall: async (file) => {
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const ext = (file.name.split('.').pop() || 'png').toLowerCase();
      const r = await window.studio?.media.saveWallpaper(buf, ext);
      if (!r?.ok) return false;
      await get().refreshWall();
      get().setWall({ enabled: true });
      return true;
    } catch { return false; }
  },
  clearWall: async () => {
    await window.studio?.media.clearWallpaper();
    if (get().wallImg) URL.revokeObjectURL(get().wallImg as string);
    set({ wallImg: null });
    get().setWall({ enabled: false });
  },
  refreshWall: async () => {
    try {
      const r = await window.studio?.media.readWallpaper();
      const prev = get().wallImg;
      if (!r?.bytes) { if (prev) URL.revokeObjectURL(prev); set({ wallImg: null }); return; }
      // copy so the Blob holds a plain ArrayBuffer (IPC returns ArrayBufferLike)
      const plain = new Uint8Array(r.bytes.byteLength);
      plain.set(r.bytes);
      const url = URL.createObjectURL(new Blob([plain], { type: wallMime(r.ext) }));
      if (prev) URL.revokeObjectURL(prev);
      set({ wallImg: url });
    } catch { /* main unavailable (browser preview) */ }
  },
  bootstrap: async () => {
    try {
      void get().refreshWall(); // wallpaper is cosmetic; never blocks the boot
      await api.initBase();
      const health = await api.getHealth();
      const voices = await api.getVoices();
      let hidden: string[] = [];
      try { hidden = await api.getHiddenVoices(); } catch { /* older server */ }
      let models: ModelEntry[] = [];
      try { models = (await api.getModels()).models; } catch { /* older server */ }
      let settings: Awaited<ReturnType<typeof api.getSettings>> | null = null;
      try { settings = await api.getSettings(); } catch { /* noop */ }
      let service: ServiceConfig | null = null;
      try { service = await api.getService(); } catch { /* noop */ }
      if (service?.auth_enabled && get().localApiKey) api.setApiKey(get().localApiKey);
      // untouched knobs mirror the server's defaults; once the user moved one,
      // our override wins (and survives a restart).
      const gd = service?.gen_defaults;
      const mirror: Partial<StudioState> = gd && !get().synthDirty
        ? {
          synthParams: {
            ...get().synthParams,
            speed: gd.speed, topK: gd.top_k, flowSteps: gd.flow_steps,
            maxRatio: gd.max_ratio, minRatio: gd.min_ratio,
            sentMinLen: gd.sent_min_len, textFrontend: gd.text_frontend,
          },
        }
        : {};
      set({
        serverOnline: true,
        serverPhase: 'ready',
        serverHint: '',
        health,
        voices,
        hiddenVoices: hidden,
        models,
        keepMode: settings?.keep_mode ?? 'always',
        resident: settings?.resident ?? 'cuda',
        devicePref: settings?.device ?? 'auto',
        activeDevice: settings?.active_device ?? 'cpu',
        devices: settings?.devices ?? [],
        engine: settings?.engine ?? 'torch',
        engines: settings?.engines ?? [],
        ovModelDir: settings?.ov_model_dir ?? '',
        torchFp16: settings?.torch_fp16 ?? false,
        serviceConfig: service,
        currentVoiceId: voices.some((v) => v.id === get().currentVoiceId)
          ? get().currentVoiceId
          : (voices[0]?.id || ''),
      });
      if (Object.keys(mirror).length) set(mirror);
    } catch {
      set({ serverOnline: false });
    }
  },
  refreshVoices: async () => {
    try {
      const voices = await api.getVoices();
      let hidden = get().hiddenVoices;
      try { hidden = await api.getHiddenVoices(); } catch { /* older server */ }
      // the selected voice may be gone now: fall forward instead of keeping a
      // ghost selection that would make the next synthesis fail
      const current = get().currentVoiceId;
      set({
        voices,
        hiddenVoices: hidden,
        currentVoiceId: voices.some((v) => v.id === current) ? current : (voices[0]?.id || ''),
      });
    } catch { /* offline */ }
  },
  deleteVoice: async (id) => {
    try {
      await api.deleteVoice(id);
      await get().refreshVoices();
      return true;
    } catch {
      return false;
    }
  },
  restorePresets: async (ids) => {
    try {
      const n = await api.restoreVoices(ids);
      await get().refreshVoices();
      return n;
    } catch {
      return 0;
    }
  },
  refreshHealth: async () => {
    try {
      set({ health: await api.getHealth() });
    } catch { /* offline — main will broadcast the phase change */ }
  },
  switchModel: async (id) => {
    if (get().modelSwitching) return;
    set({ modelSwitching: true, modelError: null });
    try {
      await api.switchModel(id);
      const health = await api.getHealth();
      let models: ModelEntry[] = [];
      try { models = (await api.getModels()).models; } catch { /* noop */ }
      set({ health, models });
    } catch (e) {
      set({ modelError: e instanceof Error ? e.message : '切换失败' });
    } finally {
      set({ modelSwitching: false });
    }
  },
  setKeepMode: async (mode) => {
    if (get().keepSaving) return;
    set({ keepSaving: true });
    try {
      const r = await api.postSettings({ keep_mode: mode });
      set({ keepMode: r.keep_mode, resident: r.resident });
    } catch { /* keep previous */ }
    finally { set({ keepSaving: false }); }
  },
  setDevicePref: async (pref) => {
    if (get().deviceSaving) return;
    set({ deviceSaving: true });
    try {
      const r = await api.postSettings({ device: pref });
      set({ devicePref: r.device, activeDevice: r.active_device, resident: r.resident });
    } catch { /* keep previous */ }
    finally { set({ deviceSaving: false }); }
  },
  setEngine: async (id) => {
    if (get().engineSaving || get().engine === id) return;
    set({ engineSaving: true });
    try {
      const r = await api.postSettings({ engine: id });
      set({
        engine: (r.engine ?? id) as EngineId,
        activeDevice: r.active_device,
        resident: r.resident,
      });
      // the engine switch rebuilds the model; refresh what the pages read
      await get().refreshHealth();
    } catch { /* keep previous */ }
    finally { set({ engineSaving: false }); }
  },
  setTorchFp16: async (on) => {
    if (get().engineSaving) return;
    set({ engineSaving: true });
    try {
      await api.postSettings({ torch_fp16: on });
      set({ torchFp16: on });
      await get().refreshHealth();
    } catch { /* keep previous */ }
    finally { set({ engineSaving: false }); }
  },
  refreshResidency: async () => {
    try {
      const s = await api.getSettings();
      set({
        resident: s.resident, keepMode: s.keep_mode, activeDevice: s.active_device,
        devices: s.devices, engine: s.engine, engines: s.engines,
        ovModelDir: s.ov_model_dir, torchFp16: s.torch_fp16,
      });
    } catch { /* noop */ }
  },
  loadSystemInfo: async () => {
    try { set({ sysInfo: await api.getSystem() }); } catch { /* noop */ }
  },
  selectVoice: (id) => set({ currentVoiceId: id }),
  setSearch: (search) => set({ search }),
  setText: (text) => set({ text }),
  toggleChip: (label, group) => {
    const chips = [...get().chips];
    const idx = chips.indexOf(label);
    if (idx >= 0) {
      chips.splice(idx, 1);
    } else {
      INSTRUCT_CHIPS.filter((c) => c.group === group && c.label !== label).forEach((c) => {
        const i = chips.indexOf(c.label);
        if (i >= 0) chips.splice(i, 1);
      });
      chips.push(label);
    }
    set({ chips });
  },
  setGroupChip: (group, label) => {
    const rest = get().chips.filter((c) => !INSTRUCT_CHIPS.some((d) => d.label === c && d.group === group));
    set({ chips: label ? [...rest, label] : rest });
  },
  setCustomInstruct: (customInstruct) => set({ customInstruct }),
  setSynthParams: (patch) => {
    const next = { ...get().synthParams, ...patch };
    localStorage.setItem(SYNTH_KEY, JSON.stringify(next));
    set({ synthParams: next, synthDirty: true });
  },
  resetSynthParams: () => {
    localStorage.removeItem(SYNTH_KEY);
    const gd = get().serviceConfig?.gen_defaults;
    const next: SynthParams = gd
      ? {
        speed: gd.speed, seed: null, topK: gd.top_k, flowSteps: gd.flow_steps,
        maxRatio: gd.max_ratio, minRatio: gd.min_ratio, sentMinLen: gd.sent_min_len,
        textFrontend: gd.text_frontend,
      }
      : { ...SYNTH_DEFAULTS };
    set({ synthParams: next, synthDirty: false });
  },
  saveTonePreset: (rawName) => {
    const name = rawName.trim().slice(0, 40);
    if (!name) return null;
    const { chips, customInstruct, synthParams: p, tonePresets } = get();
    const { seed: _seed, ...params } = p;
    const prev = tonePresets.find((t) => t.name === name);
    // same name = "update this preset", not a second one with the same label
    const entry: TonePreset = {
      id: prev?.id || `t_${Date.now().toString(36)}`,
      name,
      chips: [...chips],
      customInstruct,
      params,
      createdAt: Date.now(),
    };
    const next = prev
      ? tonePresets.map((t) => (t.id === prev.id ? entry : t))
      : [entry, ...tonePresets].slice(0, TONE_CAP);
    saveTonePresets(next);
    set({ tonePresets: next });
    return entry;
  },
  applyTonePreset: (id) => {
    const t = get().tonePresets.find((x) => x.id === id);
    if (!t) return;
    set({ chips: [...t.chips], customInstruct: t.customInstruct });
    // goes through setSynthParams so the preset sticks across a restart
    get().setSynthParams(t.params);
  },
  deleteTonePreset: (id) => {
    const next = get().tonePresets.filter((t) => t.id !== id);
    saveTonePresets(next);
    set({ tonePresets: next });
  },
  setHistoryOpen: (historyOpen) => set({ historyOpen }),  setModalVoice: (modalVoice) => set({ modalVoice }),
  addHistory: (item) => {
    const prev = get().history;
    const history = [item, ...prev].slice(0, HISTORY_CAP);
    const kept = new Set(history.map((h) => h.id));
    // Anything pushed out of the ring buffer is unreachable from the UI, so
    // release its IndexedDB row and disk copy instead of leaking them.
    const evicted = prev.filter((h) => !kept.has(h.id));
    evicted.forEach((h) => {
      h.audio = undefined;
      void idbDel(h.id);
    });
    saveHistory(history);
    set({ history });
  },
  markExported: (ids) => {
    if (ids.length === 0) return;
    const stamp = Date.now();
    const want = new Set(ids);
    const history = get().history.map((h) => (want.has(h.id) ? { ...h, exportedAt: stamp } : h));
    saveHistory(history);
    set({ history });
  },
  removeHistory: (id) => {
    const history = get().history.filter((h) => h.id !== id);
    saveHistory(history);
    void idbDel(id);
    if (get().histId === id) {
      histAudio.pause();
      releaseHistUrl();
      set({ histId: null, histPlaying: false, histProgress: 0, histElapsed: 0, histDuration: 0 });
    }
    set({ history });
  },
  clearHistory: () => {
    histAudio.pause();
    releaseHistUrl();
    saveHistory([]);
    void idbClear();
    set({ history: [], histId: null, histPlaying: false, histProgress: 0, histElapsed: 0, histDuration: 0 });
  },
  setStatus: (status, patch) => set({ status, ...patch }),
}));

// keep history playback state in sync with the shared <audio> element
histAudio.addEventListener('play', () => useStudio.setState({ histPlaying: true, histError: null }));
histAudio.addEventListener('pause', () => useStudio.setState({ histPlaying: false }));
histAudio.addEventListener('ended', () => useStudio.setState({ histPlaying: false, histProgress: 1 }));
histAudio.addEventListener('loadedmetadata', () => {
  useStudio.setState({ histDuration: Number.isFinite(histAudio.duration) ? histAudio.duration : 0 });
});
histAudio.addEventListener('timeupdate', () => {
  const d = histAudio.duration;
  useStudio.setState({
    histElapsed: histAudio.currentTime,
    histProgress: Number.isFinite(d) && d > 0 ? Math.min(1, histAudio.currentTime / d) : 0,
  });
});
histAudio.addEventListener('error', () => {
  if (histAudio.src) useStudio.setState({ histPlaying: false, histError: '音频解码失败' });
});


// Debug handle for the UI smoke test (and for diagnosing a stuck overlay in the
// field). Exposing the zustand store is read/write but purely renderer-side.
if (typeof window !== 'undefined') {
  (window as unknown as { __cosy?: typeof useStudio }).__cosy = useStudio;
}
