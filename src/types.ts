export interface Voice {
  id: string;
  name: string;
  tags: string[];
  cat: string; // hot | dialect | lang | emo | user
  hue: number;
  art: 'bars' | 'rings' | 'petals' | 'dots' | 'sunburst' | 'zigzag';
  duration: number;
  plays: string;
  favorite: boolean;
  source: 'preset' | 'user';
}

export interface ModelEntry {
  id: string;
  label: string;
  file: string;
  size_gb: number;
}

export interface HistoryItem {
  id: string;
  voiceId: string;
  voiceName: string;
  hue: number;
  art: string;
  text: string;
  chips: string[];
  duration: number;
  createdAt: number;
  /** Set when this clip has been written out (WAV batch or CSV/JSON side-car). */
  exportedAt?: number;
  audio?: Blob;
}

export type GenStatus = 'idle' | 'generating' | 'playing';

export type InstallKind = 'env-gpu' | 'env-cpu' | 'models';

export interface InstallProgress {
  kind: InstallKind;
  percent: number;
  phase: 'extract' | 'finalize';
}

export type ServerPhase = 'starting' | 'ready' | 'stopped' | 'error';

export interface ServerState {
  running: boolean;
  pid: number | null;
  port: number;
  /** Main-process boot state machine — `starting` means python is still warming. */
  phase: ServerPhase;
  /** Epoch ms when the current attempt started, so the UI can count seconds. */
  startedAt: number | null;
  /** Human hint parsed from python output ("正在加载模型权重…"). */
  hint: string;
  attempt: number;
  elapsedMs: number;
}

export interface WindowStudio {
  serverUrl(): Promise<string>;
  server: {
    state(): Promise<ServerState>;
    start(): Promise<ServerState & { ok: boolean }>;
    stop(): Promise<{ ok: boolean; running: boolean }>;
    restart(opts?: { stopOnly?: boolean }): Promise<ServerState & { ok: boolean; elapsedMs?: number }>;
    onState(cb: (s: ServerState) => void): void;
  };
  app: {
    relaunch(): Promise<void>;
    showWindow(): Promise<void>;
  };
  win: {
    minimize(): void;
    maximize(): void;
    close(): void;
    onMaximized(cb: (max: boolean) => void): void;
  };
  backend: {
    status(): Promise<{ installed: boolean; dir: string; envKind: 'gpu' | 'cpu' | 'none'; envDir: string; gpuInstalled: boolean; cpuInstalled: boolean; gpuCompatible: boolean; cpuCompatible: boolean; autoLoad: boolean }>;
    install(archivePath: string, kind: 'gpu' | 'cpu'): Promise<{ ok: boolean; message: string; dir?: string }>;
    uninstall(kind: 'gpu' | 'cpu'): Promise<{ ok: boolean; message: string }>;
    pickArchive(title: string): Promise<{ picked: boolean; path?: string }>;
    onInstallProgress(cb: (p: InstallProgress) => void): void;
    diagnostics(): Promise<{
      running: boolean; port: number; lastError: string; logPath: string; logPrev: string;
      phase: ServerPhase; startedAt: number | null; hint: string;
      python: string; pythonExists: boolean; codeDir: string;
      envKind: 'gpu' | 'cpu' | 'none'; envPath: string;
    }>;
    openLog(which?: 'prev'): Promise<{ ok: boolean; message: string }>;
  };
  models: {
    install(archivePath: string): Promise<{ ok: boolean; message: string; dir?: string }>;
    status(): Promise<{ found: boolean; dir: string }>;
  };
  media: {
    saveAudio(id: string, data: Uint8Array): Promise<{ ok: boolean }>;
    readAudio(id: string): Promise<Uint8Array | null>;
    deleteAudio(id: string): Promise<{ ok: boolean }>;
    clearAudio(): Promise<{ ok: boolean }>;
    exportBatch(items: { name: string; data: Uint8Array }[]): Promise<{
      ok: number;
      failed: number;
      canceled: boolean;
      dir?: string;
    }>;
  };
}

declare global {
  interface Window {
    studio?: WindowStudio;
  }
}

export const CAT_LABELS: Record<string, string> = {
  hot: '热门音色',
  dialect: '方言专区',
  lang: '多语种',
  emo: '情绪演绎',
  user: '我的克隆',
};

// chips -> instruct2 fragment, grouped so only one per group applies
export interface ChipDef {
  label: string;
  group: 'd' | 'e' | 's';
  instruct: string;
}

export const INSTRUCT_CHIPS: ChipDef[] = [
  { label: '粤语', group: 'd', instruct: '请用广东话表达。' },
  { label: '四川话', group: 'd', instruct: '请用四川话表达。' },
  { label: '上海话', group: 'd', instruct: '请用上海话表达。' },
  { label: '东北话', group: 'd', instruct: '请用东北话表达。' },
  { label: '开心', group: 'e', instruct: '请非常开心地说这句话。' },
  { label: '伤心', group: 'e', instruct: '请非常伤心地说一句话。' },
  { label: '生气', group: 'e', instruct: '请非常生气地说这句话。' },
  { label: '语速快', group: 's', instruct: '请用尽可能快地语速说一句话。' },
  { label: '语速慢', group: 's', instruct: '请用尽可能慢地语速说一句话。' },
];

export const TAG_INSERTS: { label: string; tag: string }[] = [
  { label: 'breath', tag: '[breath]' },
  { label: 'laughter', tag: '[laughter]' },
  { label: 'sigh', tag: '[sigh]' },
  { label: 'strong', tag: '<strong></strong>' },
  { label: 'cough', tag: '[cough]' },
];
