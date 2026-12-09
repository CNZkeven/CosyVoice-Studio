import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('studio', {
  serverUrl: () => ipcRenderer.invoke('server:url'),
  server: {
    state: () => ipcRenderer.invoke('server:state') as Promise<{ running: boolean; pid: number | null; port: number }>,
    start: () => ipcRenderer.invoke('server:start') as Promise<{ ok: boolean; running: boolean; port: number }>,
    stop: () => ipcRenderer.invoke('server:stop') as Promise<{ ok: boolean; running: boolean }>,
    restart: (opts?: { stopOnly?: boolean }) =>
      ipcRenderer.invoke('server:restart', opts) as Promise<{ ok: boolean; running: boolean; port: number; elapsedMs?: number }>,
    onState: (cb: (s: { running: boolean; pid: number | null; port: number }) => void) => {
      ipcRenderer.on('server:state', (_e, s) => cb(s));
    },
  },
  app: {
    relaunch: () => ipcRenderer.invoke('app:relaunch'),
    showWindow: () => ipcRenderer.invoke('window:show'),
  },
  win: {
    minimize: () => ipcRenderer.invoke('win:minimize'),
    maximize: () => ipcRenderer.invoke('win:maximize'),
    close: () => ipcRenderer.invoke('win:close'),
    onMaximized: (cb: (max: boolean) => void) => {
      ipcRenderer.on('window:maximized', (_e, v) => cb(v));
    },
  },
  backend: {
    status: () => ipcRenderer.invoke('backend:status') as Promise<{ installed: boolean; dir: string; envKind: 'gpu' | 'cpu' | 'none'; envDir: string; gpuInstalled: boolean; cpuInstalled: boolean; gpuCompatible: boolean; cpuCompatible: boolean; autoLoad: boolean }>,
    install: (archivePath: string, kind: 'gpu' | 'cpu') =>
      ipcRenderer.invoke('backend:install', archivePath, kind) as Promise<{ ok: boolean; message: string; dir?: string }>,
    uninstall: (kind: 'gpu' | 'cpu') =>
      ipcRenderer.invoke('backend:uninstall', kind) as Promise<{ ok: boolean; message: string }>,
    pickArchive: (title: string) =>
      ipcRenderer.invoke('backend:pickArchive', title) as Promise<{ picked: boolean; path?: string }>,
    onInstallProgress: (cb: (p: { kind: 'env-gpu' | 'env-cpu' | 'models'; percent: number; phase: 'extract' | 'finalize' }) => void) => {
      ipcRenderer.on('install:progress', (_e, p) => cb(p));
    },
    diagnostics: () => ipcRenderer.invoke('backend:diagnostics') as Promise<{
      running: boolean; port: number; lastError: string; logPath: string;
      python: string; pythonExists: boolean; codeDir: string;
      envKind: 'gpu' | 'cpu' | 'none'; envPath: string;
    }>,
    openLog: () => ipcRenderer.invoke('backend:openLog') as Promise<{ ok: boolean; message: string }>,
  },
  models: {
    install: (archivePath: string) =>
      ipcRenderer.invoke('models:install', archivePath) as Promise<{ ok: boolean; message: string; dir?: string }>,
    status: () => ipcRenderer.invoke('models:status') as Promise<{ found: boolean; dir: string }>,
  },
  media: {
    saveAudio: (id: string, data: Uint8Array) =>
      ipcRenderer.invoke('media:saveAudio', id, data) as Promise<{ ok: boolean }>,
    readAudio: (id: string) =>
      ipcRenderer.invoke('media:readAudio', id) as Promise<Uint8Array | null>,
    deleteAudio: (id: string) =>
      ipcRenderer.invoke('media:deleteAudio', id) as Promise<{ ok: boolean }>,
    clearAudio: () => ipcRenderer.invoke('media:clearAudio') as Promise<{ ok: boolean }>,
    exportBatch: (items: { name: string; data: Uint8Array }[]) =>
      ipcRenderer.invoke('media:exportBatch', items) as Promise<{
        ok: number;
        failed: number;
        canceled: boolean;
        dir?: string;
      }>,
  },
});
