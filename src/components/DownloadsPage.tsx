import { useEffect, useRef, useState } from 'react';
import {
  RefreshCw, CloudDownload, PackageCheck, CheckCircle2, Loader2, Cpu, HardDrive,
  ArrowUpCircle, FileArchive, Package,
} from 'lucide-react';
import { useStudio } from '../store';
import { checkArchiveName, type ArchiveCheck } from '../installGuard';
import { HelpTip } from './HelpTip';

type BackendStatus = {
  installed: boolean; dir: string; envKind: 'gpu' | 'cpu' | 'none'; envDir: string;
  gpuInstalled: boolean; cpuInstalled: boolean; cpuBundled: boolean; cpuDownloaded: boolean;
  gpuCompatible: boolean; cpuCompatible: boolean; autoLoad: boolean;
};

type UpdateInfo = {
  ok: boolean; message?: string;
  current?: string; latest?: string; file?: string; size?: number; notes?: string;
  updateAvailable?: boolean;
};

const fmtSize = (n: number): string => {
  if (!n) return '';
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
  if (n >= 1048576) return `${Math.round(n / 1048576)} MB`;
  return `${Math.round(n / 1024)} KB`;
};

/**
 * 下载管理 — one page for everything the app can fetch: the GPU env archive,
 * the model weights (+ the OpenVINO IR drop) and new app releases. Environment
 * and model management used to live on the settings page; it moved here when
 * app updates joined the same family, so settings keeps only runtime knobs.
 */
export function DownloadsPage() {
  const {
    beginInstall, patchInstall, clearInstall, showDialog, reconnectBackend,
  } = useStudio();

  // ---- software update -----------------------------------------------------
  const [upd, setUpd] = useState<UpdateInfo | null>(null);
  const [updBusy, setUpdBusy] = useState(false);

  const checkUpdate = async () => {
    setUpdBusy(true);
    try { setUpd(await window.studio?.updater?.check() ?? null); }
    finally { setUpdBusy(false); }
  };
  useEffect(() => { void checkUpdate(); }, []);

  // ---- env / model management (moved from the settings page) ---------------
  const [backendStatus, setBackendStatus] = useState<BackendStatus | null>(null);
  const [backendBusy, setBackendBusy] = useState(false);
  const [modelStatus, setModelStatus] = useState<{ found: boolean; dir: string } | null>(null);
  const [modelBusy, setModelBusy] = useState(false);
  const [modelMsg, setModelMsg] = useState('');
  const [ovStatus, setOvStatus] = useState<{ installed: boolean; dir?: string } | null>(null);

  useEffect(() => {
    void window.studio?.backend.status().then(setBackendStatus);
    void window.studio?.models.status().then(setModelStatus);
    void window.studio?.dl.status().then((s) => setOvStatus({ installed: !!s.ovInstalled, dir: s.ovDir }));
  }, []);

  // Download phases feed the same central install overlay the manual extract
  // path uses — one progress language for every big file this app fetches.
  useEffect(() => {
    const b = typeof window !== 'undefined' ? window.studio : undefined;
    if (!b?.dl) return;
    b.dl.onProgress((p) => {
      const st = useStudio.getState();
      if (!st.installJob) return;
      if (p.phase === 'download' || p.phase === 'listing' || p.phase === 'verify') {
        const speed = p.speed > 0 ? ` · ${(p.speed / 1048576).toFixed(1)} MB/s` : '';
        st.patchInstall({ percent: Math.max(2, Math.round(p.percent)), stage: `下载中 ${Math.round(p.percent)}%${speed}` });
      }
    });
  }, []);

  const startUpdate = async () => {
    const b = typeof window !== 'undefined' ? window.studio : undefined;
    if (!b?.dl || updBusy) return;
    setUpdBusy(true);
    beginInstall({
      kind: 'app-update',
      title: '正在下载新版本',
      subtitle: upd?.file ? `${upd.file}${upd.size ? ` · ${fmtSize(upd.size)}` : ''} · 来自 ModelScope` : '正在获取安装包',
    });
    const r = await b.dl.start('app-update');
    clearInstall();
    setUpdBusy(false);
    if (!r.ok) {
      showDialog({ tone: 'error', title: '更新下载失败', message: r.message || '未知错误' });
      return;
    }
    // success: main has spawned the NSIS installer and quits the app — nothing
    // left to do here, the window is about to close on its own
  };

  // While the service is down, the status line above already says so; nothing
  // else to poll here — the block heads re-check after every install action.

  // Non-standard file names still install, but only after an explicit confirm.
  const confirmNonStandard = (check: ArchiveCheck): Promise<boolean> => new Promise((resolve) => {
    showDialog({
      tone: 'warn',
      title: '安装包名称不符合规范',
      message: `当前文件：${check.name}\n官方命名：${check.expected}\n\n该文件不像是本应用发布的安装包，继续安装可能失败或解压出错误的结构。仍要继续吗？`,
      confirmLabel: '仍要安装',
      cancelLabel: '取消',
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    });
  });

  const installEnv = async (kind: 'gpu' | 'cpu') => {
    const label = kind === 'gpu' ? 'GPU 推理环境' : 'CPU 推理环境';
    setBackendBusy(true);
    try {
      const pick = await window.studio?.backend.pickArchive(`选择 ${label}包`);
      if (!pick?.picked || !pick.path) return;
      const check = checkArchiveName(pick.path, kind === 'gpu' ? 'env-gpu' : 'env-cpu');
      if (!check.ok && !(await confirmNonStandard(check))) return;

      beginInstall({ kind: kind === 'gpu' ? 'env-gpu' : 'env-cpu', title: `正在安装 ${label}`, subtitle: check.name });
      const r = await window.studio?.backend.install(pick.path, kind);
      if (!r?.ok) {
        clearInstall();
        showDialog({ tone: 'error', title: `${label}安装失败`, message: r?.message || '未知错误' });
        return;
      }
      patchInstall({ percent: 100, phase: 'starting', stage: '正在启动后端服务…' });
      const ok = await reconnectBackend();
      clearInstall();
      const st = await window.studio?.backend.status();
      if (st) setBackendStatus(st);
      showDialog({
        tone: ok ? 'ok' : 'warn',
        title: ok ? '安装完成' : '安装完成，但后端未连接',
        message: ok
          ? `${label}已就绪，后端服务已自动启动并连接成功。建议重启应用让全部设置彻底生效。`
          : `${label}已安装，但后端没能自动连接。请重启应用，然后到本页确认环境状态；若仍失败，检查环境包是否完整。`,
        restart: true,
        cancelLabel: '稍后',
      });
    } finally {
      setBackendBusy(false);
    }
  };

  const uninstallEnv = async (kind: 'gpu' | 'cpu') => {
    const label = kind === 'gpu' ? 'GPU 推理环境' : 'CPU 推理环境';
    setBackendBusy(true);
    try {
      const r = await window.studio?.backend.uninstall(kind);
      const st = await window.studio?.backend.status();
      if (st) setBackendStatus(st);
      showDialog({ tone: 'ok', title: '已卸载', message: `${label}已移除。后端服务已停止，重新安装后可再次连接。` });
    } finally {
      setBackendBusy(false);
    }
  };

  const downloadEnvGpu = async () => {
    const b = typeof window !== 'undefined' ? window.studio : undefined;
    if (!b?.dl || backendBusy) return;
    setBackendBusy(true);
    beginInstall({ kind: 'env-gpu', title: '正在下载 GPU 推理环境', subtitle: 'CosyVoice_Env_GPU.7z · 约 2.3 GB · 来自 ModelScope' });
    const r = await b.dl.start('env-gpu');
    if (!r.ok) {
      clearInstall();
      setBackendBusy(false);
      showDialog({ tone: 'error', title: 'GPU 环境包下载失败', message: r.message || '未知错误' });
      return;
    }
    patchInstall({ percent: 100, phase: 'starting', stage: '正在启动后端服务…' });
    const ok = await reconnectBackend();
    clearInstall();
    const st = await b.backend.status();
    if (st) setBackendStatus(st);
    showDialog({
      tone: ok ? 'ok' : 'warn',
      title: ok ? '安装完成' : '安装完成，但后端未连接',
      message: ok
        ? 'GPU 推理环境已就绪，后端服务已自动启动并连接成功。建议重启应用让全部设置彻底生效。'
        : 'GPU 推理环境已安装，但后端没能自动连接。请重启应用，然后到本页确认环境状态。',
      restart: true,
      cancelLabel: '稍后',
    });
    setBackendBusy(false);
  };

  const installModels = async () => {
    setModelBusy(true);
    setModelMsg('');
    try {
      const pick = await window.studio?.backend.pickArchive('选择模型包');
      if (!pick?.picked || !pick.path) return;
      const check = checkArchiveName(pick.path, 'models');
      if (!check.ok && !(await confirmNonStandard(check))) return;

      beginInstall({ kind: 'models', title: '正在安装模型包', subtitle: check.name });
      const r = await window.studio?.models.install(pick.path);
      if (!r?.ok) {
        clearInstall();
        showDialog({ tone: 'error', title: '模型包安装失败', message: r?.message || '未知错误' });
        return;
      }
      patchInstall({ percent: 100, phase: 'starting', stage: '正在启动后端服务…' });
      const ok = await reconnectBackend();
      clearInstall();
      const st = await window.studio?.models.status();
      if (st) setModelStatus(st);
      setModelMsg(r.message);
      showDialog({
        tone: ok ? 'ok' : 'warn',
        title: ok ? '模型安装完成' : '模型安装完成，但后端未连接',
        message: ok
          ? '模型文件已就绪，后端服务已自动连接。建议重启应用后再开始合成。'
          : '模型文件已就绪，但后端没能自动连接。请重启应用后确认模型与后端状态。',
        restart: true,
        cancelLabel: '稍后',
      });
    } finally {
      setModelBusy(false);
    }
  };

  const downloadOv = async () => {
    const b = typeof window !== 'undefined' ? window.studio : undefined;
    if (!b?.dl || backendBusy) return;
    setBackendBusy(true);
    beginInstall({ kind: 'models', title: '正在下载 OpenVINO 模型', subtitle: 'Fun-CosyVoice3-0.5B-2512-ov · 约 2.7 GB · 来自 ModelScope' });
    const r = await b.dl.start('ov');
    if (!r.ok) {
      clearInstall();
      setBackendBusy(false);
      showDialog({ tone: 'error', title: 'OpenVINO 模型下载失败', message: r.message || '未知错误' });
      return;
    }
    patchInstall({ percent: 100, phase: 'starting', stage: '正在启动后端服务…' });
    await reconnectBackend();
    clearInstall();
    const s = await b.dl.status();
    setOvStatus({ installed: !!s.ovInstalled, dir: s.ovDir });
    showDialog({
      tone: 'ok', title: '下载完成',
      message: 'OpenVINO 模型（IR 权重）已就绪，可在设置页把推理引擎切换为 OpenVINO。',
      cancelLabel: '知道了',
    });
    setBackendBusy(false);
  };

  // auto-refresh backend status when a dl job lands (extract reconnects it)
  const lastPhase = useRef('');
  useEffect(() => {
    const b = typeof window !== 'undefined' ? window.studio : undefined;
    if (!b?.dl) return;
    b.dl.onProgress((p) => {
      if (p.phase === lastPhase.current) return;
      if (p.phase === 'done' || p.phase === 'error') {
        lastPhase.current = p.phase;
        void window.studio?.backend.status().then(setBackendStatus);
        void window.studio?.models.status().then(setModelStatus);
      }
    });
  }, []);

  return (
    <div className="settings-wrap">
      <div className="cs-page-head">
        <h1 className="cs-h1">
          下载管理
          <HelpTip
            label="下载管理：查看说明"
            text="应用会从网上获取的东西都在这里：软件新版本、GPU 推理环境、模型权重与 OpenVINO 模型。全部来自 ModelScope，国内直连、支持断点续传。"
          />
        </h1>
      </div>

      {/* ---------- 1. 软件更新 ---------- */}
      <div className="set-block">
        <div className="set-block-head">
          <span className="set-block-icon"><ArrowUpCircle size={20} /></span>
          <div>
            <b>软件更新</b>
            <span>{upd?.current ? `当前版本 v${upd.current}` : '检查中…'}</span>
          </div>
          {updBusy && <Loader2 size={18} className="spin" style={{ marginLeft: 'auto' }} />}
        </div>
        <div className="set-card">
          {!window.studio?.updater ? (
            <div className="set-row">
              <div className="set-row-txt">
                <b>浏览器预览</b>
                <span>更新检测需要应用运行环境。</span>
              </div>
            </div>
          ) : upd?.ok && upd.updateAvailable ? (
            <>
              <div className="set-row">
                <div className="set-row-txt">
                  <b>发现新版本 v{upd.latest}</b>
                  <span>
                    当前 v{upd.current}
                    {upd.size ? ` · 安装包 ${fmtSize(upd.size)}` : ''}
                  </span>
                </div>
                <div className="set-row-ctl">
                  <button className="cs-tonal sm" disabled={updBusy} onClick={() => void startUpdate()}>
                    <CloudDownload size={18} />下载并安装
                  </button>
                </div>
              </div>
              {upd.notes && (
                <div className="set-row"><span className="set-note" style={{ marginTop: 0 }}>{upd.notes}</span></div>
              )}
              <div className="set-row">
                <span className="set-note" style={{ marginTop: 0 }}>
                  下载完成后会自动运行安装程序并关闭应用，全程无需手动操作；设置与已下载的模型、环境均保留。
                </span>
              </div>
            </>
          ) : upd?.ok ? (
            <div className="set-row">
              <div className="set-row-txt">
                <b><CheckCircle2 size={16} style={{ verticalAlign: -2, marginRight: 6 }} />已是最新版本</b>
                <span>当前 v{upd.current} · 最新 v{upd.latest}</span>
              </div>
              <div className="set-row-ctl">
                <button className="cs-ghost sm" disabled={updBusy} onClick={() => void checkUpdate()}>
                  <RefreshCw size={16} />重新检查
                </button>
              </div>
            </div>
          ) : (
            <div className="set-row">
              <div className="set-row-txt">
                <b>检查更新失败</b>
                <span>{upd?.message || '无法连接 ModelScope'}</span>
              </div>
              <div className="set-row-ctl">
                <button className="cs-ghost sm" disabled={updBusy} onClick={() => void checkUpdate()}>
                  <RefreshCw size={16} />重试
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ---------- 2. 推理环境 ---------- */}
      <div className="set-block">
        <div className="set-block-head">
          <span className="set-block-icon"><Cpu size={20} /></span>
          <div>
            <b>推理环境</b>
            <span>{backendStatus ? (backendStatus.installed
              ? (backendStatus.envKind === 'gpu' ? 'GPU 加速已启用' : 'CPU 环境') + ' · ' + backendStatus.envDir
              : '尚未安装推理环境，请在下方安装') : '检测中…'}</span>
          </div>
          {backendBusy && <Loader2 size={18} className="spin" style={{ marginLeft: 'auto' }} />}
        </div>
        <div className="set-card">
          <div className="st-env-grid">
            <div className="st-env-card">
              <div className="st-env-head">
                <b>GPU 推理环境</b>
                <span className={`st-env-badge ${backendStatus?.gpuInstalled ? 'ok' : ''}`}>{backendStatus?.gpuInstalled ? '已安装' : '未安装'}</span>
              </div>
              <p>CosyVoice_Env_GPU.7z · 约 2.3 GB · 含 CUDA 加速（需 N 卡）与完整 OpenVINO</p>
              {backendStatus && !backendStatus.gpuCompatible && (
                <p className="st-test fail">推理环境与新版应用不兼容，请重新安装环境包</p>
              )}
              {backendStatus?.gpuInstalled ? (
                <button className="cs-ghost sm" disabled={backendBusy}
                  onClick={() => void uninstallEnv('gpu')}>
                  卸载
                </button>
              ) : (
                <div className="st-env-btns">
                  <button className="cs-tonal sm" disabled={backendBusy}
                    onClick={() => void downloadEnvGpu()}>
                    <CloudDownload size={18} />在线下载
                  </button>
                  <button className="cs-ghost sm" disabled={backendBusy}
                    onClick={() => void installEnv('gpu')}>
                    选择环境包并安装
                  </button>
                </div>
              )}
            </div>
            <div className="st-env-card">
              <div className="st-env-head">
                <b>CPU 推理环境</b>
                <span className={`st-env-badge ${backendStatus?.cpuInstalled ? 'ok' : ''}`}>
                  {backendStatus?.cpuBundled ? '已内置' : backendStatus?.cpuInstalled ? '已安装' : '未安装'}
                </span>
              </div>
              <p>{backendStatus?.cpuBundled ? '随安装包提供，无需额外下载 · 无显卡也能跑，速度约为实时的 1/3' : 'CosyVoice_Env_CPU_*.7z · 约 1 GB · 无显卡也能跑，速度较慢'}</p>
              {backendStatus && !backendStatus.cpuCompatible && (
                <p className="st-test fail">
                  检测到旧版 CPU 环境（无 OpenVINO），已自动改用内置环境；可卸载旧环境释放约 1 GB
                </p>
              )}
              {backendStatus?.cpuDownloaded && (
                <button className="cs-ghost sm" disabled={backendBusy}
                  onClick={() => void uninstallEnv('cpu')}>
                  卸载旧环境
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ---------- 3. 模型文件 ---------- */}
      <div className="set-block">
        <div className="set-block-head">
          <span className="set-block-icon"><Package size={20} /></span>
          <div>
            <b>模型文件</b>
            <span>{modelStatus ? (modelStatus.found ? `已就绪 · ${modelStatus.dir}` : '未找到，可从 ModelScope 在线下载，或导入离线模型包') : '检测中…'}</span>
          </div>
          {modelBusy && <Loader2 size={18} className="spin" style={{ marginLeft: 'auto' }} />}
        </div>
        <div className="set-card">
          <div className="set-row">
            <div className="set-row-txt">
              <b><FileArchive size={16} style={{ verticalAlign: -2, marginRight: 6 }} />语音模型权重</b>
              <span>精简约 5.4 GB / 完整约 9.1 GB · 支持断点续传</span>
            </div>
            <div className="set-row-ctl">
              <button
                className="cs-tonal sm"
                onClick={() => window.dispatchEvent(new Event('cosy:setup'))}
              >
                <CloudDownload size={18} />在线下载
              </button>
              <button className="cs-tonal sm" disabled={modelBusy} onClick={() => void installModels()}>
                <PackageCheck size={18} />选择模型包并安装
              </button>
            </div>
          </div>
          {modelMsg && (
            <div className="set-row">
              <span className={modelMsg.includes('完成') || modelMsg.includes('已存在') ? 'st-test ok' : 'st-test'} style={{ marginTop: 0 }}>{modelMsg}</span>
            </div>
          )}
          <div className="set-row">
            <div className="set-row-txt">
              <b><HardDrive size={16} style={{ verticalAlign: -2, marginRight: 6 }} />OpenVINO 模型（核显 / NPU 推理用）</b>
              <span>{ovStatus ? (ovStatus.installed ? `已就绪 · ${ovStatus.dir}` : '未下载 · 约 2.7 GB · 下载后可在设置页切换 OpenVINO 引擎') : '检测中…'}</span>
            </div>
            <div className="set-row-ctl">
              {!ovStatus?.installed && (
                <button className="cs-tonal sm" disabled={backendBusy} onClick={() => void downloadOv()}>
                  <CloudDownload size={18} />在线下载
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
