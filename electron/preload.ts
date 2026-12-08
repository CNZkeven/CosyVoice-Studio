import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('studio', {
  serverUrl: () => ipcRenderer.invoke('server:url'),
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
    onInstallProgress: (cb: (pct: number) => void) => {
      ipcRenderer.on('install:progress', (_e, pct) => cb(pct));
    },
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
